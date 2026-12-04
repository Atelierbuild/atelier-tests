// Starts a Storm request as a background job and polls it, reporting progress.
// Resolves with the finished result ({ id, workflow, provider, … }).
import { api } from './api.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runStorm(body, onProgress = () => {}) {
  const { job_id } = await api.post('/storm/workflow', { ...body, async: true });
  let misses = 0;
  for (;;) {
    await sleep(1500);
    let j;
    try {
      j = await api.get(`/storm/jobs/${job_id}`);
      misses = 0;
    } catch (e) {
      // A blip in the connection shouldn't lose the job; give up after a while.
      if (e.status === 404 || ++misses > 8) throw e;
      continue;
    }
    if (j.progress) onProgress(j.progress);
    if (j.status === 'done') return j.result;
    if (j.status === 'error') throw new Error(j.error || 'Storm failed');
  }
}
