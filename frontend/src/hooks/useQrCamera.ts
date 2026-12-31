import { type RefObject, useEffect, useRef, useState } from "react";
import { createQrReader } from "../lib/qrReader";

const READ_EVERY_MS = 150;
/** How long a code must be out of view before it counts as shown again. */
const SEEN_AGAIN_AFTER_MS = 2_000;

export type CameraState = "starting" | "ready" | "blocked" | "missing";

const openRearCamera = (): Promise<MediaStream> =>
  navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
  });

const isRefusal = (error: unknown): boolean => error instanceof DOMException && error.name === "NotAllowedError";

type QrCameraOptions = {
  videoRef: RefObject<HTMLVideoElement>;
  /** Keeps the camera on without reading, so the next scan needs no new permission and no wait. */
  isPaused: boolean;
  onCode: (code: string) => void;
};

/** Shows the rear camera in the video and calls `onCode` once for each QR code held up to it. */
export const useQrCamera = ({ videoRef, isPaused, onCode }: QrCameraOptions): CameraState => {
  const [state, setState] = useState<CameraState>("starting");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const lastSeen = useRef({ code: "", at: 0 });
  const latestOnCode = useRef(onCode);

  useEffect(() => {
    latestOnCode.current = onCode;
  }, [onCode]);

  useEffect(() => {
    let isClosed = false;
    let isOpening = false;
    let opened: MediaStream | null = null;

    const open = async () => {
      // Browsers offer no camera at all on a page that is not served over https.
      if (!navigator.mediaDevices?.getUserMedia) {
        setState("missing");
        return;
      }
      if (isOpening) return;
      isOpening = true;
      try {
        const next = await openRearCamera();
        if (isClosed) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        opened = next;
        setStream(next);
      } catch (error) {
        if (!isClosed) setState(isRefusal(error) ? "blocked" : "missing");
      } finally {
        isOpening = false;
      }
    };

    // Safari ends the camera when the tablet sleeps or another app is opened.
    const reopenIfEnded = () => {
      if (document.visibilityState !== "visible") return;
      if (opened?.getVideoTracks().some((track) => track.readyState === "ended")) void open();
    };

    void open();
    document.addEventListener("visibilitychange", reopenIfEnded);
    return () => {
      isClosed = true;
      document.removeEventListener("visibilitychange", reopenIfEnded);
      opened?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!stream || !video || isPaused) return undefined;

    let isStopped = false;
    let timer: number | undefined;
    // The pass just used is often still in front of the camera when reading starts again.
    lastSeen.current.at = Date.now();

    const start = async () => {
      if (video.srcObject !== stream) video.srcObject = stream;
      const read = await createQrReader();
      // Safari can refuse to play for a moment. The video also has autoplay, so it starts by itself.
      await video.play().catch(() => undefined);
      if (isStopped) return;
      setState("ready");

      const readPicture = async () => {
        const code = video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA ? await read(video) : null;
        if (isStopped) return;
        if (code) {
          const now = Date.now();
          const isNew = code !== lastSeen.current.code || now - lastSeen.current.at > SEEN_AGAIN_AFTER_MS;
          lastSeen.current = { code, at: now };
          if (isNew) latestOnCode.current(code);
        }
        timer = window.setTimeout(() => void readPicture(), READ_EVERY_MS);
      };
      void readPicture();
    };

    start().catch(() => {
      if (!isStopped) setState("missing");
    });
    return () => {
      isStopped = true;
      window.clearTimeout(timer);
    };
  }, [isPaused, stream, videoRef]);

  return state;
};
