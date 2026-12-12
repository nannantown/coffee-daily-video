/** Build silent preview props, or timed audio props with --durations=output/audio-durations.json. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { computeCardTimeline } from "./content-format.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (name) => process.argv.find((value) => value.startsWith(`--${name}=`))?.slice(name.length + 3);
const data = JSON.parse(readFileSync(resolve(root, "data/asairi-followup-v1.json"), "utf8"));
const durationsPath = arg("durations");
const durations = durationsPath ? JSON.parse(readFileSync(resolve(durationsPath), "utf8")) : {};
const slides = data.projects;
const ending = { ...data.ending, narration: data.endingNarration };
if (durationsPath) {
  for (const key of [...slides.map((_, i) => `project-${i + 1}`), "ending"]) {
    if (!Number.isFinite(durations[key]) || durations[key] <= 0) {
      throw new Error(`Missing or invalid audio duration: ${key}`);
    }
  }
}
const { slides: slideFrames, ending: endingFrames, total } = computeCardTimeline(durations, slides.length);
const props = {
  format: data.format,
  look: "classic",
  withAudio: Boolean(durationsPath),
  slides,
  ending,
  timeline: { slides: slideFrames, ending: endingFrames, total },
};
const out = resolve(arg("out") || resolve(root, "output/asairi-followup-props.json"));
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(props, null, 2)}\n`);
console.log(`Props → ${out} (${(total / 30).toFixed(1)}s, audio ${props.withAudio ? "on" : "off"})`);
