import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { SAMPLE_MANIFESTS } from "../core/playback/sampleEngine";

describe("Bundled Studio Samples", () => {
  it("bundles all manifest piano, guitar, strings, and electric_piano MP3 sample files on disk", () => {
    const root = path.resolve(process.cwd(), "public", "samples");
    for (const preset of ["piano", "guitar", "strings", "electric_piano"]) {
      for (const entry of SAMPLE_MANIFESTS[preset]) {
        const filePath = path.join(root, preset, entry.file);
        expect(fs.existsSync(filePath)).toBe(true);
        expect(fs.statSync(filePath).size).toBeGreaterThan(5000);
      }
    }
  });
});
