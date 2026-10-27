import { inspectFile, prepareFile } from './safe-processor.js';
import { patchDuration } from './duration-patch.js';

self.onmessage = async ({ data }) => {
  try {
    if (data.action === 'inspect') {
      const result = await inspectFile(data.file);
      self.postMessage({ ok: true, action: 'inspect', ...result });
    } else if (data.action === 'process') {
      const result = await prepareFile(data.file);
      self.postMessage({ ok: true, action: 'process', ...result });
    } else if (data.action === 'duration') {
      const result = await patchDuration(data.file);
      self.postMessage({ ok: true, action: 'duration', ...result });
    }
  } catch (error) {
    self.postMessage({ ok: false, action: data.action, error: error instanceof Error ? error.message : 'Could not process this MP4.' });
  }
};
