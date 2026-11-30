// Builds one episode end to end. With no API keys it uses assets/sample-episode.json and silent audio,
// so you can check the video pipeline works before adding keys.
const episodes = require('../server/episodes');
const store = require('../server/store');
(async () => {
  const ep = await episodes.build({ language: 'en', subject: 'math', topic: 'giving change', channel: 'test' });
  episodes.bus.on(ep.id, (p) => process.stdout.write(`\r${p.progress}% ${p.message}            `));
  await new Promise((resolve) => {
    const t = setInterval(() => {
      const e = store.getEpisode(ep.id);
      if (e.status !== 'working') { clearInterval(t); console.log('\n', e.status, e.error || '', JSON.stringify(e.segments, (k, v) => (k === 'captions' ? undefined : v), 1)); resolve(); }
    }, 500);
  });
  setTimeout(() => process.exit(0), 400);
})();
