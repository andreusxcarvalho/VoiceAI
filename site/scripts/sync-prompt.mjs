import { readFileSync, writeFileSync } from "node:fs";

const prompt = readFileSync(new URL("../../server/prompts/create-system.md", import.meta.url), "utf8");
writeFileSync(new URL("../worker/create-system-prompt.ts", import.meta.url), `export default ${JSON.stringify(prompt)};\n`);
