"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Result = { added: { filename: string; type: string }[]; duplicates: string[]; rejected: string[]; expandedFrom?: string; kml?: { matched: string[]; unmatched: string[] } };

/**
 * Drag-and-drop upload. Files go one per request (the host caps a request at about 4 MB), so a large WhatsApp
 * export is better sent to Claude in chat or dropped in the deal's Drive folder.
 */
export function UploadBox({ endpoint, hint }: { endpoint: string; hint?: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);
  async function send(files: FileList | File[]) {
    const list = [...files];
    const lines: string[] = [];
    for (const [i, f] of list.entries()) {
      setBusy(`Uploading ${i + 1} of ${list.length}: ${f.name}`);
      if (f.size > 4 * 1024 * 1024) {
        lines.push(`${f.name}: over 4 MB — send it to Claude in chat or put it in the deal's Drive folder`);
        continue;
      }
      const fd = new FormData();
      fd.append("file", f);
      try {
        const r = await fetch(endpoint, { method: "POST", body: fd });
        const j = (await r.json()) as Result & { error?: string };
        if (!r.ok) lines.push(`${f.name}: ${j.error ?? r.statusText}`);
        else {
          if (j.expandedFrom) lines.push(`${j.expandedFrom}: opened, ${j.added.length} files added`);
          else if (j.added.length) lines.push(`${f.name}: added as ${j.added[0].type.replace(/_/g, " ")}`);
          if (j.duplicates.length) lines.push(`Already on file: ${j.duplicates.join(", ")}`);
          if (j.rejected.length) lines.push(`Not accepted: ${j.rejected.join("; ")}`);
          if (j.kml) lines.push(`Boundaries: matched ${j.kml.matched.length}${j.kml.unmatched.length ? `, not matched ${j.kml.unmatched.join(", ")}` : ""}`);
        }
      } catch {
        lines.push(`${f.name}: upload failed, try again`);
      }
    }
    setBusy(null);
    setLog(lines);
    router.refresh();
  }
  return (
    <div>
      <div
        className={`drop-zone ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer.files.length) void send(e.dataTransfer.files);
        }}
      >
        <p style={{ margin: "0 0 0.5rem" }}>Drop files here, or</p>
        <button type="button" className="secondary" onClick={() => input.current?.click()} disabled={!!busy}>Choose files</button>
        <input ref={input} type="file" multiple hidden onChange={(e) => e.target.files && void send(e.target.files)} />
        {hint && <p className="small" style={{ margin: "0.5rem 0 0" }}>{hint}</p>}
      </div>
      {busy && <p className="small muted" role="status">{busy}</p>}
      {log.length > 0 && (
        <ul className="small" role="status">
          {log.map((l, i) => <li key={i}>{l}</li>)}
        </ul>
      )}
    </div>
  );
}
