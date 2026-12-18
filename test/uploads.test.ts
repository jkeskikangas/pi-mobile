import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { safeName, saveUploads, UPLOAD_DIR } from "../src/uploads.ts";

const b64 = (s: string) => Buffer.from(s).toString("base64");

test("safeName strips traversal, dots and control bytes", () => {
	assert.equal(safeName("../../etc/passwd"), "passwd");
	assert.equal(safeName("C:\\Users\\a\\report.pdf"), "report.pdf");
	assert.equal(safeName(".env"), "env");
	assert.equal(safeName(".."), "upload");
	assert.equal(safeName(""), "upload");
	assert.equal(safeName("a\u0000b"), "ab");
	assert.equal(safeName(null), "upload");
});

test("uploads land in one hidden dir, keep bytes, never clobber", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pmup-"));
	const one = saveUploads(cwd, [{ name: "notes.txt", data: b64("hello 世界") }]);
	assert.equal(one.length, 1);
	assert.match(one[0], /(^|\/)\.pi-mobile-uploads\/notes\.txt$/);
	assert.equal(readFileSync(one[0], "utf8"), "hello 世界");

	// a real file already in the workspace must not be touched; a repeated upload-name gets a suffix, not a clobber
	writeFileSync(join(cwd, "keep.txt"), "sacred");
	const dup = saveUploads(cwd, [{ name: "keep.txt", data: b64("first") }, { name: "keep.txt", data: b64("second") }]);
	assert.notEqual(dup[0], dup[1]);
	assert.equal(readFileSync(dup[0], "utf8"), "first");
	assert.equal(readFileSync(dup[1], "utf8"), "second");
	assert.equal(readFileSync(join(cwd, "keep.txt"), "utf8"), "sacred");
	const listed = readdirSync(join(cwd, UPLOAD_DIR)).sort();
	assert.ok(listed.includes("notes.txt") && listed.includes("keep.txt") && listed.includes(dup[1].split("/").pop()), JSON.stringify(listed));
	assert.equal(listed.length, 3);
});

test("empty files, count and size are rejected", () => {
	const cwd = mkdtempSync(join(tmpdir(), "pmup-"));
	assert.throws(() => saveUploads(cwd, [{ name: "e", data: "" }]), /empty/);
	assert.throws(() => saveUploads(cwd, Array.from({ length: 5 }, (_, i) => ({ name: `f${i}`, data: b64("hi") }))), /at most 4/);
	assert.throws(() => saveUploads(cwd, [{ name: "big", data: b64("a".repeat(9 * 1024 * 1024)) }]), /8 MB/);
	assert.deepEqual(saveUploads(cwd, undefined), []);
	assert.deepEqual(saveUploads(cwd, []), []);
});
