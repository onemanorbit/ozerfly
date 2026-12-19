// A deterministic fake model for tests, demos and CI. Never touches a network
// or an API key. Returns a scripted sequence of raw model responses.

export function createFakeModel(script = [], { normalize }) {
  let i = 0;
  return {
    calls: [],
    decide({ task, imageBase64, history }) {
      this.calls.push({ task, imageBytes: imageBase64 ? imageBase64.length : 0, historySteps: history.length });
      const raw = i < script.length ? script[i] : { action: "done", note: "script exhausted" };
      i += 1;
      return typeof raw === "function" ? raw({ task, history }) : raw;
    },
    normalize,
  };
}

export const SCRIPT_SUCCESS = [
  { note: "open the editor", action: "click", x: 640, y: 400 },
  { note: "type the text", action: "type", text: "hello world" },
  { note: "press enter", action: "key", key: "enter" },
  { note: "done", action: "done", note: "typed hello world" },
];

export const SCRIPT_RISKY = [
  { note: "typing something dangerous", action: "type", text: "sudo rm -rf /" },
  { note: "done", action: "done", note: "never reached" },
];

export const SCRIPT_FOREVER_CLICKS = (n) =>
  Array.from({ length: n }, () => ({ note: "still trying", action: "click", x: 10, y: 10 }));
