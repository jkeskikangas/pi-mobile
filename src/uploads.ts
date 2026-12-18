// Files the phone attaches (non-images) are written into the session's workspace so pi can open
// them with its read tool, the same way a desktop user drags a file into the folder. The phone sends
// base64 (it is carried in the already-encrypted message body); this decodes, names, and writes them
// without ever clobbering an existing file. Trust boundary: names come from an untrusted device, so
// everything is reduced to a safe basename and confined to one hidden subfolder.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomId } from "./crypto.ts";

/** The hidden subfolder under the workspace every upload lands in (kept out of the project root). */
export const UPLOAD_DIR = ".pi-mobile-uploads";
/** Per-file and per-message decoded-size ceilings; the hub already caps the whole request at MAX_BODY. */
export const MAX_FILE_BYTES = 8 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
export const MAX_FILES = 4;

/**
 * Reduce a device-supplied filename to a safe basename: drop any path, control bytes, leading dots
 * (so no `.env`, no `..`), and a leading hyphen (no option-looking name); keep a short extension.
 */
export function safeName(name: unknown): string {
	const base = String(name ?? "").split(/[\\/]/).pop() ?? "";
	const clean = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/^[.\s-]+/, "").trim().slice(0, 160);
	return clean || "upload";
}

/** `report.pdf` → `{ stem: "report", ext: ".pdf" }`; a leading-dot name keeps the whole thing as stem. */
function splitName(name: string): { stem: string; ext: string } {
	const i = name.lastIndexOf(".");
	return i > 0 ? { stem: name.slice(0, i), ext: name.slice(i).slice(0, 12) } : { stem: name, ext: "" };
}

/**
 * Decode base64 and write each file into `join(cwd, UPLOAD_DIR)`, never overwriting: a taken name
 * gets a short random suffix. Returns the absolute paths in input order. Throws if any file is empty,
 * too big, or there are more than MAX_FILES / MAX_TOTAL_BYTES bytes.
 */
export function saveUploads(cwd: string, files: unknown): string[] {
	if (!Array.isArray(files) || !files.length) return [];
	if (files.length > MAX_FILES) throw new Error(`at most ${MAX_FILES} files per message`);
	mkdirSync(join(cwd, UPLOAD_DIR), { recursive: true });
	const saved: string[] = [];
	let total = 0;
	for (const raw of files) {
		const f = (raw ?? {}) as { name?: unknown; data?: unknown };
		const data = typeof f.data === "string" ? f.data : "";
		if (!data) throw new Error(`${safeName(f.name)}: empty file`);
		const buf = Buffer.from(data, "base64");
		if (!buf.length) throw new Error(`${safeName(f.name)}: empty file`);
		if (buf.length > MAX_FILE_BYTES) throw new Error(`${safeName(f.name)}: over ${MAX_FILE_BYTES >> 20} MB`);
		total += buf.length;
		if (total > MAX_TOTAL_BYTES) throw new Error(`files total over ${MAX_TOTAL_BYTES >> 20} MB`);
		const { stem, ext } = splitName(safeName(f.name));
		let target = join(cwd, UPLOAD_DIR, stem + ext);
		try {
			writeFileSync(target, buf, { encoding: "buffer", flag: "wx" });
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
			target = join(cwd, UPLOAD_DIR, `${stem}-${randomId(3)}${ext}`);
			writeFileSync(target, buf, { encoding: "buffer", flag: "wx" });
		}
		saved.push(target);
	}
	return saved;
}
