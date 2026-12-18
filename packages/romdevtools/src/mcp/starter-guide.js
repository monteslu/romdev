// Prefer a matching game mechanic over a theme or a word in a title.
// Only suggest IDs present on the requested system. Some targets also
// have a small reference that is a closer match than a full game.
const loops = [
  [/\b(?:catch(?:ing|er)?|basket|collect(?:ing)? falling)\b/i,
    ["catch_game", "shmup"],
    "Keep horizontal movement and falling objects. Replace firing with beneficial and harmful collisions. Test scoring, life loss and restart.",
    "Keep the catcher and item movement. Add any missing hazards and check the life and restart rules."],
  [/\b(?:breakout|brick breaker|pinball|pong|paddle)\b/i,
    ["sports"], "Keep the ball and paddle physics. Change the targets, scoring and reset rules."],
  [/\b(?:racing|racer|driving|drive|kart|slalom|lane[s]?)\b/i,
    ["racing"], "Start with steering and obstacle movement. Adjust the course, speed and finish condition."],
  [/\b(?:jump\w*|platforms?|platformer|side[- ]scroller|beat[- ]?em[- ]?up)\b/i,
    ["platformer"], "Keep movement and collision. Check jump reach, pickups and the win condition after edits."],
  [/\b(?:shmup|shooter|shoot(?:ing)?|shoot[- ]?em[- ]?up|bullet hell|tower defen[cs]e|enemy waves?|projectiles?)\b/i,
    ["shmup"], "Start with movement, object spawning and hits. Change the wave pattern and objectives."],
  [/\b(?:puzzle|match[- ]?(?:3|three)|board game|card game|turn[- ]based|falling blocks?|grid|rpg|chess|sokoban)\b/i,
    ["puzzle"], "Reuse the grid and game states. Replace the piece, turn and scoring rules."],
  [/\b(?:sports?|football|soccer|tennis|hockey|baseball|basketball|volleyball)\b/i,
    ["sports"], "Start with player controls and scoring. Check team size and possession rules."],
];

export function starterIntent(query) {
  return loops.some(([pattern]) => pattern.test(query));
}

export function starterGuide(query, available) {
  if (!query) return;
  if (available["3d"] && /\b(?:fox hollow|bx3d|ridge|3[- ]?d|rotating (?:camera|world|landscape))\b/i.test(query) &&
      !/\b(?:racing|racer|driving|kart|lane|flight|shooter)\b/i.test(query))
    return {template:"3d",advice:"Edit the native Fox Hollow game file. Keep its bank layout and .ridge generator. Test movement, rotation and jumping with the fork replay."};
  const rule = loops.find(([pattern]) => pattern.test(query));
  if (!rule) return;
  const [, choices, advice, direct] = rule;
  const templates = choices[0] === "shmup" && /\b(?:2p|two[- ]player|2[- ]player|co[- ]?op)\b/i.test(query)
    ? ["shmup_2p", ...choices] : choices;
  const template = templates.find(id => Object.hasOwn(available,id));
  if (!template) return;
  if (available[template].orchard) return {template,advice:"Edit game.h for drop timing, lives, score, speed and hazards. Run the fork testGameplay call before and after edits. Adapt romdev-test.json to changed rules."};
  return {template, advice:template==="catch_game" ? direct : advice};
}
