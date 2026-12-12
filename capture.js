// Optional SN74 refresh. Only public GitHub URLs are read, on explicit request.
(function () {
  'use strict';

  const commonJS = typeof module !== 'undefined' && module.exports;
  const registry = commonJS ? require('./registry.js') : globalThis.TempoRegistry;

  function parse(text, name) {
    try {
      return JSON.parse(text.replace(/^\uFEFF/, ''));
    } catch {
      throw new Error(`${name} is not valid JSON.`);
    }
  }

  const shaPattern = /^[0-9a-f]{40}$/i;
  async function capture(ref = 'main', request = fetch) {
    async function get(url) {
      const response = await request(url, {
        redirect: 'error', signal: AbortSignal.timeout(15000),
        mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store',
        ...(commonJS ? { headers: { 'User-Agent': 'tempo-diff' } } : {}),
      });
      if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${url}`);
      return response.text();
    }

    // Resolve the branch once so a push cannot mix two different configurations.
    let revision = ref;
    if (ref === 'main' || ref === 'test') {
      const url = 'https://api.github.com/repos/entrius/gittensor/commits/' + ref;
      revision = parse(await get(url), 'GitHub commit').sha;
    }
    if (typeof revision !== 'string' || !shaPattern.test(revision)) {
      throw new Error('Expected main, test or a full 40-character Git commit SHA.');
    }
    const base = `https://raw.githubusercontent.com/entrius/gittensor/${revision}/gittensor`;
    const constants = await get(base + '/constants.py');
    // Read the upstream literal without importing or evaluating Python.
    const lines = constants.split(/\r?\n/).filter(line => /^\s*OSS_EMISSION_SHARE\b/.test(line));
    const match = lines.length === 1 && /^OSS_EMISSION_SHARE\s*=\s*(\d+(?:\.\d+)?)\s*(?:#.*)?$/.exec(lines[0]);
    if (!match) throw new Error('Expected one literal OSS_EMISSION_SHARE assignment in constants.py.');
    const raw = await get(base + '/validator/weights/master_repositories.json');
    const result = { ossShare: Number(match[1]), repositories: parse(raw, 'Repository registry'), revision };
    registry.compare(result, result);
    return result;
  }

  const api = Object.freeze({ capture });
  if (commonJS) module.exports = api;
  else globalThis.TempoCapture = api;
})();
