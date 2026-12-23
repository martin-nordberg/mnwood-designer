import { createSignal, For, onSettled, Show } from "solid-js";
import {
  type OpenedFile,
  pickFile,
  readHandle,
  saveAs,
  saveToHandle,
} from "../persistence/files.ts";
import type { MnwdFileV1 } from "../persistence/schema.ts";
import { launchQueueAvailable, openInNewWindow, takeHandoff } from "../persistence/windows.ts";
import { generateBench } from "./bench/model.ts";

interface Loaded {
  file: MnwdFileV1;
  opened?: OpenedFile;
  name: string;
  source: string;
}

/** Phase 0 task 0.8: open, validate, save, new-window handoff and OS launches. */
export function FileSpike(props: { launched?: FileSystemFileHandle }) {
  const [loaded, setLoaded] = createSignal<Loaded>();
  const [log, setLog] = createSignal<string[]>([]);
  const [error, setError] = createSignal<{ message: string; details: string[] }>();
  const [compress, setCompress] = createSignal(false);
  const say = (s: string) => setLog((l) => [...l, s]);

  const load = async (handle: FileSystemFileHandle, source: string) => {
    const r = await readHandle(handle);
    if (!r.ok) {
      // A bad file leaves the current model untouched [NFR-22].
      setError({ message: r.message, details: r.details });
      say(`${source}: refused ${handle.name}`);
      return;
    }
    setError(undefined);
    setLoaded({ file: r.file, opened: r.opened, name: handle.name, source });
    document.title = `${r.file.model.meta.title} · Emmenwood Designer`;
    say(
      `${source}: ${handle.name} · ${(r.bytes / 1024).toFixed(0)} KB${r.gzipped ? " gzip" : ""} · ${r.ms.toFixed(1)} ms`,
    );
  };

  const open = async () => {
    const handle = await pickFile();
    if (handle) await load(handle, "Open");
  };

  const save = async (force = false) => {
    const l = loaded();
    if (!l?.opened) return saveAsNew();
    const r = await saveToHandle(l.opened, touch(l.file), { compress: compress(), force });
    if (r.ok) {
      setLoaded({ ...l, opened: r.opened });
      say(`Saved ${l.name} · ${(r.bytes / 1024).toFixed(0)} KB${compress() ? " gzip" : ""}`);
    } else if (r.reason === "changed-on-disk") {
      if (confirm(`${l.name} was changed by another program since you opened it. Overwrite it?`))
        await save(true);
    } else say(`Save: ${r.reason}`);
  };

  const saveAsNew = async () => {
    const l = loaded();
    const file = l?.file ?? (generateBench() as MnwdFileV1);
    const r = await saveAs(touch(file), file.model.meta.title, compress());
    if (r.ok) {
      setLoaded({ file, opened: r.opened, name: r.opened.handle.name, source: "Save As" });
      say(`Saved as ${r.opened.handle.name} · ${(r.bytes / 1024).toFixed(0)} KB`);
    } else say(`Save As: ${r.reason}`);
  };

  const newWindow = async () => {
    const handle = await pickFile();
    if (handle) await openInNewWindow(handle);
  };

  onSettled(() => {
    say(
      launchQueueAvailable()
        ? "launchQueue: available"
        : "launchQueue: not available (open from the installed app)",
    );
    if (props.launched) void load(props.launched, "Launch");
    void takeHandoff().then((h) => {
      if (h) void load(h, "Handoff");
      document.body.setAttribute("data-file-spike-ready", "true");
    });
    // Test hooks (Playwright cannot drive the OS file pickers).
    Object.assign(window, { __fileSpike: { load, openInNewWindow } });
  });

  return (
    <section class="spike">
      <h1>File spike</h1>
      <p>
        <button type="button" onClick={() => void open()}>
          Open…
        </button>{" "}
        <button type="button" onClick={() => void save()}>
          Save
        </button>{" "}
        <button type="button" onClick={() => void saveAsNew()}>
          Save As… (bench-500 if nothing is open)
        </button>{" "}
        <button type="button" onClick={() => void newWindow()}>
          Open in new window…
        </button>{" "}
        <label>
          <input
            type="checkbox"
            checked={compress()}
            onChange={(e) => setCompress(e.currentTarget.checked)}
          />{" "}
          Compress
        </label>
      </p>
      <Show when={error()}>
        {(e) => (
          <div class="file-error" role="alert" data-testid="file-error">
            <strong>{e().message}</strong>
            <For each={e().details}>{(d) => <div>{d}</div>}</For>
          </div>
        )}
      </Show>
      <Show when={loaded()}>
        {(l) => (
          <p data-testid="loaded">
            {l().file.model.meta.title} · {Object.keys(l().file.model.instances).length} parts ·{" "}
            {Object.keys(l().file.model.joints).length} joints · from {l().source}
          </p>
        )}
      </Show>
      <div class="bench-log" data-testid="file-log">
        <For each={log()}>{(line) => <div>{line}</div>}</For>
      </div>
    </section>
  );
}

const touch = (file: MnwdFileV1): MnwdFileV1 => ({
  ...file,
  model: { ...file.model, meta: { ...file.model.meta, modified: new Date().toISOString() } },
});
