"""Isolated software-only libretro worker for explicitly configured trusted LRPS2."""

import ctypes as c
import hashlib
import json
import os
import resource
import shutil
import struct
import sys
import zlib

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
# The core reserves a 320 MiB shared memory file while booting.
_, hard = resource.getrlimit(resource.RLIMIT_FSIZE)
limit = 1 << 30 if hard == resource.RLIM_INFINITY else min(1 << 30, hard)
if limit < 320 << 20:
    sys.exit("LRPS2 needs a file size limit of at least 320 MiB for shared RAM")
resource.setrlimit(resource.RLIMIT_FSIZE, (limit, limit))


def fail(message):
    print(message, file=sys.stderr, flush=True)
    os._exit(1)


job = json.load(sys.stdin)
wd = os.fsencode(os.getcwd())
os.makedirs("pcsx2/bios")
bios = os.path.basename(job["bios"])
shutil.copyfile(job["bios"], os.path.join("pcsx2/bios", bios))
lib = c.CDLL(job["core"])
U, I, B, P, S = c.c_uint, c.c_int, c.c_bool, c.c_void_p, c.c_size_t
options = {
    b"pcsx2_bios": os.fsencode(bios),
    b"pcsx2_renderer": b"Software (SW)",
    b"pcsx2_fastboot": b"enabled",
    b"pcsx2_widescreen_hint": b"disabled",
    b"pcsx2_upscale_multiplier": b"1x Native (PS2)",
}


@c.CFUNCTYPE(None, I, c.c_char_p)
def log(level, fmt):
    if level >= 2:
        print(fmt[:240], file=sys.stderr, flush=True)


@c.CFUNCTYPE(B, U, P)
def env(cmd, data):
    if cmd in (9, 31):
        c.cast(data, c.POINTER(c.c_char_p))[0] = wd
        return True
    if cmd == 27:
        c.cast(data, c.POINTER(P))[0] = c.cast(log, P)
        return True
    if cmd == 15:
        var = c.cast(data, c.POINTER(c.c_char_p))
        value = options.get(var[0])
        var[1] = value
        return value is not None
    if cmd == 10:
        return c.cast(data, c.POINTER(I))[0] == 1
    return cmd in (11, 16, 18, 32, 37)


image = None


@c.CFUNCTYPE(None, P, U, U, S)
def video(data, w, h, pitch):
    global image
    if (
        data
        and data != P(-1).value
        and 0 < w <= 2048
        and 0 < h <= 1200
        and w * 4 <= pitch <= 16384
    ):
        image = struct.pack("<II", w, h) + b"".join(
            c.string_at(data + y * pitch, w * 4) for y in range(h)
        )


@c.CFUNCTYPE(S, P, S)
def audio(data, n):
    return n


@c.CFUNCTYPE(None)
def poll():
    pass


ports = []
buttons = [
    "b",
    "y",
    "select",
    "start",
    "up",
    "down",
    "left",
    "right",
    "a",
    "x",
    "l",
    "r",
    "l2",
    "r2",
    "l3",
    "r3",
]


@c.CFUNCTYPE(c.c_int16, U, U, U, U)
def state(port, device, index, key):
    if port >= len(ports):
        return 0
    pad = ports[port]
    if device == 1 and key == 256:
        return c.c_int16(
            sum(1 << i for i, name in enumerate(buttons) if pad.get(name, False))
        ).value
    if device == 5 and index == 2 and key in (12, 13):
        return round(32767 * pad.get("axes", {}).get("lt" if key == 12 else "rt", 0))
    if device == 1 and key < 16:
        return int(pad.get(buttons[key], False))
    if device == 5 and index < 2 and key < 2:
        return round(
            32767
            * pad.get("axes", {}).get(("lx", "ly", "rx", "ry")[2 * index + key], 0)
        )
    return 0


class Game(c.Structure):
    _fields_ = [("path", c.c_char_p), ("data", P), ("size", S), ("meta", c.c_char_p)]


lib.retro_set_environment(env)
lib.retro_set_video_refresh(video)
lib.retro_set_audio_sample_batch(audio)
lib.retro_set_input_poll(poll)
lib.retro_set_input_state(state)
lib.retro_init()
game = Game(os.fsencode(job["path"]), None, 0, None)
lib.retro_load_game.restype = B
if not lib.retro_load_game(c.byref(game)):
    fail(
        "LRPS2 rejected the game. Check the disc, BIOS and Software (SW) renderer support."
    )
print("loaded", file=sys.stderr, flush=True)
if job.get("state"):
    # Give the software GS and VM time to initialize before state restore.
    # Only frames after restoring the state count toward the input timeline.
    for _ in range(240):
        lib.retro_run()
    with open(job["state"], "rb") as f:
        blob = f.read(96 << 20)
    if blob.startswith(b"#RZIPv"):
        length = struct.unpack_from("<Q", blob, 12)[0]
        if not 0 < length <= 96 << 20:
            fail("Invalid state size")
        pos = 20
        raw = bytearray()
        while len(raw) < length:
            n = struct.unpack_from("<I", blob, pos)[0]
            pos += 4
            dec = zlib.decompressobj()
            block = dec.decompress(blob[pos : pos + n], length - len(raw) + 1)
            if not dec.eof or not block or len(raw) + len(block) > length:
                fail("Invalid state chunk")
            raw += block
            pos += n
        blob = bytes(raw)
    if blob.startswith(b"RASTATE"):
        if blob[:12] != b"RASTATE\x01MEM ":
            fail("Unsupported RetroArch state layout")
        size = struct.unpack_from("<I", blob, 12)[0]
        if size > len(blob) - 16:
            fail("Truncated state")
        blob = blob[16 : 16 + size]
    if not blob.startswith(b"BIOS") or len(blob) < 32 << 20:
        fail("Expected an LRPS2 state")
    lib.retro_unserialize.restype = B
    if not lib.retro_unserialize(c.c_char_p(blob), S(len(blob))):
        fail(
            "LRPS2 rejected the state. Capture a new state with this core, BIOS and game."
        )
    image = None
    print("restored", file=sys.stderr, flush=True)
lib.retro_get_memory_data.restype = P
ram = lib.retro_get_memory_data(2)
if not ram or lib.retro_get_memory_size(2) < 32 << 20:
    fail("No EE RAM")
targets = []
for addr, old, new in job["edits"]:
    if addr % 4 or not 0 <= addr < 32 << 20:
        fail("Invalid EE address")
    ptr = U.from_address(ram + addr)
    if ptr.value != old:
        fail("Stale EE word at " + hex(addr) + ": " + hex(ptr.value))
    targets.append((ptr, old, new))
trace = job.get("trace")
samples = []
frame = 0
for step in job["steps"]:
    ports = step.get("input", {}).get("ports", [])
    for _ in range(step["frames"]):
        for ptr, old, new in targets:
            if ptr.value not in (old, new):
                fail("EE word changed during replay")
            # Touching even an unchanged word on a compiled EE code page
            # can trigger the core's memory protection handler.
            if ptr.value != new:
                ptr.value = new
        lib.retro_run()
        frame += 1
        if trace:
            if not image:
                fail("Missing trace frame")
            values = {}
            for field in trace["fields"]:
                address = field["address"]
                if address % 4 or not 0 <= address < 32 << 20:
                    fail("Invalid trace address")
                kind = {"u32": U, "i32": I, "f32": c.c_float}[field["type"]]
                values[field["name"]] = kind.from_address(ram + address).value
            samples.append({"image": hashlib.sha256(image).hexdigest(), "values": values})
        if frame in job["frames"]:
            if not image:
                fail("No software frame")
            with open(str(frame) + ".raw", "xb") as f:
                f.write(image)
if trace:
    with open("trace.json", "x") as f:
        json.dump({"hz": trace["hz"], "inputHash": job["inputHash"], "samples": samples}, f, allow_nan=False)
if job.get("saveState"):
    lib.retro_serialize_size.restype = S
    size = lib.retro_serialize_size()
    if not 32 << 20 <= size <= 96 << 20:
        fail("Invalid LRPS2 state size")
    buf = c.create_string_buffer(size)
    lib.retro_serialize.restype = B
    if not lib.retro_serialize(buf, S(size)):
        fail("Could not save LRPS2 state")
    with open("final.state", "xb") as f:
        f.write(buf)
    with open("words.json", "x") as f:
        json.dump(
            [
                {"address": addr, "before": U.from_address(ram + addr).value}
                for addr in job["watch"]
            ],
            f,
        )
# Every replay has its own process. Exit without running Python finalizers
# while native VM threads still own callbacks into this interpreter.
os._exit(0)
