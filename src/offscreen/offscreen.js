import { GazeEngine } from './gaze-engine.js';
import { createModelClient } from './model-client.js';

const simplify = createModelClient(chrome.runtime.getURL('model-worker.js'), chrome.runtime.getURL(''));

const send = (message) => chrome.runtime.sendMessage(message).catch(() => {});

const gaze = new GazeEngine({
  solutionPath: chrome.runtime.getURL('mediapipe/face_mesh'),
  onGaze: (x, y, noise) => send({ type: 'cg:gaze', x, y, noise }),
  onStatus: (status) => send({ type: 'cg:tracker-status', status }),
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || message.target !== 'offscreen') return false;
  switch (message.type) {
    case 'start-camera':
      gaze.start();
      break;
    case 'stop-camera':
      gaze.stop();
      break;
    case 'calibrate':
      sendResponse({ recorded: gaze.calibrate(message.x, message.y, message.kind) });
      return false;
    case 'clear-calibration':
      gaze.clearCalibration();
      break;
    case 'warm':
      simplify.warm();
      break;
    case 'simplify':
      simplify(message.text).then(sendResponse);
      return true;
  }
  sendResponse({});
  return false;
});
