window.CartwiseBarcodeCamera = (() => {
  function ensureAvailable() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      throw new Error("Camera access requires HTTPS, or localhost on this device.");
    }
    if (!window.ZXingBrowser?.BrowserMultiFormatReader || !window.ZXing?.DecodeHintType) {
      throw new Error("The barcode decoder did not load. Check your internet connection and refresh.");
    }
  }

  async function listCameras() {
    ensureAvailable();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
    });
    stream.getTracks().forEach((track) => track.stop());
    const cameras = await window.ZXingBrowser.BrowserCodeReader.listVideoInputDevices();
    if (!cameras.length) throw new Error("No camera was found on this device.");
    return cameras;
  }

  async function start(video, deviceId, onDetected, onError) {
    ensureAvailable();
    const hints = new Map([[window.ZXing.DecodeHintType.TRY_HARDER, true]]);
    const reader = new window.ZXingBrowser.BrowserMultiFormatReader(hints);
    const videoConstraints = {
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    };
    if (deviceId) videoConstraints.deviceId = { exact: deviceId };
    else videoConstraints.facingMode = { ideal: "environment" };

    let active = true;
    let stopped = false;
    let readerControls = null;
    let lastBarcode = "";
    let lastDetectedAt = 0;
    const controls = await reader.decodeFromConstraints(
      { audio: false, video: videoConstraints },
      video,
      (result, error, frameControls) => {
        if (!active) {
          frameControls.stop();
          return;
        }
        if (result) {
          const barcode = result.getText();
          const now = Date.now();
          if (barcode === lastBarcode) {
            lastDetectedAt = now;
            return;
          }
          lastBarcode = barcode;
          lastDetectedAt = now;
          Promise.resolve(onDetected(barcode)).catch((callbackError) => {
            if (onError) onError(callbackError);
          });
          return;
        }
        if (lastBarcode && Date.now() - lastDetectedAt > 1200) lastBarcode = "";
        const normalMiss = error && (
          ["NotFoundException", "ChecksumException", "FormatException"].includes(error.name)
          || /No MultiFormat Readers were able to detect the code/i.test(error.message || "")
        );
        if (error && !normalMiss && onError) onError(error);
      }
    );
    readerControls = controls;
    if (!active) readerControls.stop();

    return {
      stop() {
        if (stopped) return;
        stopped = true;
        active = false;
        if (readerControls) readerControls.stop();
        video.srcObject = null;
      },
    };
  }

  return { listCameras, start };
})();
