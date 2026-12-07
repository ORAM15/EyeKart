/* Bounded, local MediaPipe VIDEO inference in a classic same-origin worker. */
'use strict';

let detector;
let previousTimestamp = -Infinity;
const MODEL_DIRECTORY = '/assets/vendor/mediapipe';

self.onmessage = async ({ data }) => {
  const { id, type, timestamp, bitmap } = data;
  try {
    if (type === 'initialize') {
      importScripts(`${MODEL_DIRECTORY}/vision_bundle.js`);
      const { FaceLandmarker, FilesetResolver } = self.Vision;
      const files = await FilesetResolver.forVisionTasks(MODEL_DIRECTORY);
      detector = await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: `${MODEL_DIRECTORY}/face_landmarker.task`, delegate: 'CPU' },
        runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: false
      });
      self.postMessage({ id, ok: true });
      return;
    }
    if (type !== 'detect' || !detector || !bitmap || !Number.isFinite(timestamp)) {
      throw new Error('Invalid tracker request.');
    }
    const videoTimestamp = Math.max(timestamp, previousTimestamp + 1);
    previousTimestamp = videoTimestamp;
    const { faceLandmarks } = detector.detectForVideo(bitmap, videoTimestamp);
    self.postMessage({ id, ok: true, result: { faceLandmarks } });
  } catch {
    self.postMessage({ id, ok: false });
  } finally {
    bitmap?.close();
  }
};
