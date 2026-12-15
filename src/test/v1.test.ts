import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { loadConfig } from "../config.js";
import { init } from "../init.js";
import { defaultCommand, install } from "../install.js";
import { MAJOR, VERSION } from "../meta.js";
import { workflowYml } from "../templates.js";
import { NODE_PKG, read, tmpRepo } from "./helpers.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

describe("major version written into other repositories", () => {
  it("MAJOR matches package.json, so hooks and workflows never point at an older major", () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
    assert.equal(MAJOR, String(pkg.version).split(".")[0]);
    assert.equal(MAJOR, VERSION.split(".")[0]);
  });

  it("the CI workflow and the default hook command use gearness@MAJOR", () => {
    for (const lang of ["en", "pt-BR"] as const) {
      const yml = workflowYml(lang);
      assert.match(yml, new RegExp(`npx --yes gearness@${MAJOR} doctor --ci`));
      assert.doesNotMatch(yml, /gearness@0\b/);
    }
    assert.equal(defaultCommand(tmpRepo({ "package.json": NODE_PKG })), `npx --yes gearness@${MAJOR}`);
  });

  it("re-running install moves a hook written by 0.x to the current major", () => {
    const dir = tmpRepo({ "package.json": NODE_PKG });
    init(dir);
    const config = loadConfig(dir).config!;
    install(dir, config, { only: ["claude"], command: "npx --yes gearness@0" });
    assert.match(read(dir, ".claude/settings.json"), /gearness@0/);
    const [again] = install(dir, config, { only: ["claude"] });
    assert.equal(again.action, "updated");
    const settings = read(dir, ".claude/settings.json");
    assert.match(settings, new RegExp(`gearness@${MAJOR}`));
    assert.doesNotMatch(settings, /gearness@0/);
  });
});
