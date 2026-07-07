import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { rmSync } from "node:fs";

const cwd = new URL("..", import.meta.url);
const stateDir = new URL("../.booking-cli", import.meta.url);

function runCli(args, options = {}) {
  return spawnSync(process.execPath, ["./bin/booking-cli.js", ...args], {
    cwd,
    encoding: "utf8",
    ...options,
  });
}

function clearState() {
  rmSync(stateDir, { recursive: true, force: true });
}

test("CLI fixture supports staged search, rooms, book flow", () => {
  clearState();

  const search = runCli([
    "search",
    "Paris, France",
    "--checkin",
    "2026-08-10",
    "--checkout",
    "2026-08-12",
    "--backend",
    "fixture",
  ]);

  assert.equal(search.status, 0, search.stderr);
  assert.match(search.stdout, /Found 5 hotels:/);
  assert.match(search.stdout, /3\. Pullman Paris Tour Eiffel/);
  assert.match(search.stdout, /booking-cli rooms <hotel-number>/);
  assert.doesNotMatch(search.stdout, /via fixture/);

  const rooms = runCli(["rooms", "3"]);

  assert.equal(rooms.status, 0, rooms.stderr);
  assert.match(rooms.stdout, /Pullman Paris Tour Eiffel/);
  assert.match(rooms.stdout, /Found 1 room options:/);
  assert.match(rooms.stdout, /booking-cli book <room-option-number>/);

  const book = runCli(["book", "1"]);

  assert.equal(book.status, 0, book.stderr);
  assert.match(book.stdout, /^Booking form:\nhttps:\/\/www\.booking\.com\/hotel\/fr\/tour-eiffel\.html\?/);
  assert.match(book.stdout, /stage=1/);
  assert.match(book.stdout, /nr_rooms_fixture=1/);

  clearState();
});

test("interactive UI creates a saved search", () => {
  clearState();

  const result = runCli(["ui", "--backend", "fixture"], {
    input: "Paris, France\n2026-08-10\n2026-08-12\n2\n1\n\n0\n",
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Booking CLI/);
  assert.match(result.stdout, /Found 5 hotels:/);
  assert.doesNotMatch(result.stdout, /via fixture/);
  assert.match(result.stdout, /booking-cli rooms <hotel-number>/);

  clearState();
});
