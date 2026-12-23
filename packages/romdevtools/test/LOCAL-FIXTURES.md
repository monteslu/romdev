# Optional test inputs

Use synthetic data for normal tests. Keep game images, saves, project manifests, benchmark inputs and reports outside the checkout. Pass only the paths needed for the test you are running.

- `ROMDEV_TEST_GB`, `ROMDEV_TEST_GENESIS`, `ROMDEV_TEST_C64` and `ROMDEV_TEST_N64` select individual homebrew files. The N64 analysis tests expect a populated function tree. `SYNC32_SDK` selects a checkout with built SDK examples.
- `ROMDEV_TEST_OBJDUMP` selects a MIPS objdump. `ROMDEV_PERMUTER_CORPUS` selects a single jobs directory with recorded scores.
- For compiler integration tests, set `ROMDEV_DECOMP_INTEGRATION=1`, `ROMDEV_AUDIT_PROJECT`, `ROMDEV_AUDIT_SYMBOL` and `ROMDEV_AUDIT_CANDIDATE`. Supply a candidate for the selected symbol. The HTTP measurement test also needs `ROMDEV_AUDIT_URL` and two adjacent extern declarations. `ROMDEV_TEST_WORKSPACE` selects a retained workbench comparison workspace.
- `ROMDEV_FIELD_FIXTURE` selects a JSON object for the HTTP field tests. Supply `project`, `symbol`, `candidate` (absolute file path), `alias`, `wrongAlias`, `artifactId`, `swaps` (expected instruction index pairs) and `jobId` (a stopped no-progress search). The valid candidate must give an exact linked match with two relocation spelling differences.
- `ROMDEV_BENCHMARK_CASES` selects a JSON benchmark with a registered `project` and a nonempty `cases` array. Each case needs a unique `id` and `symbol`. Optional fields include `segment`, `candidate`, `originalOwner`, `alternative` and a literal `find` and `replace` pair. Paths resolve beside the manifest. Cases without a candidate use that symbol's saved compilation history.
