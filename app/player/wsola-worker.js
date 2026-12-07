// Renders a loop off the main thread (see wsola.js). In: { id, chs, sr, a, b, speed, pitch }; out: { id, out }.
importScripts('wsola.js');
onmessage = (e) => {
  const { id, chs, sr, a, b, speed, pitch } = e.data;
  let out = null;
  try { out = Wsola.renderLoop(chs, sr, a, b, speed, pitch); } catch {}
  postMessage({ id, out }, out ? out.map((x) => x.buffer) : []);
};
