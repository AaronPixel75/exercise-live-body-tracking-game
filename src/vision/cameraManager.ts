export type CameraErrorCode =
  | 'unsupported'
  | 'permission-denied'
  | 'no-camera'
  | 'device-busy'
  | 'unknown';

export class CameraError extends Error {
  public readonly code: CameraErrorCode;

  constructor(code: CameraErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'CameraError';
  }
}

export class CameraManager {
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;

  public get isActive(): boolean {
    return (
      this.stream !== null &&
      this.stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
    );
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }

  public getVideoElement(): HTMLVideoElement | null {
    return this.videoElement;
  }

  public async start(videoEl?: HTMLVideoElement): Promise<HTMLVideoElement> {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      throw new CameraError(
        'unsupported',
        'Webcam capture is not supported in this browser or requires a secure HTTPS context.'
      );
    }

    // Stop any previous stream cleanly before requesting a new one
    this.stop();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 30, max: 30 },
        },
      });
    } catch (err) {
      const domErr = err as DOMException | undefined;
      const name = domErr?.name ?? '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        throw new CameraError(
          'permission-denied',
          'Camera access was denied. Grant webcam permission in your browser settings to enable body tracking, or continue with keyboard controls.'
        );
      }
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        throw new CameraError(
          'no-camera',
          'No webcam was detected on this device. Connect a camera and try again, or explore The Forgotten Isles using keyboard controls.'
        );
      }
      if (name === 'NotReadableError' || name === 'TrackStartError') {
        throw new CameraError(
          'device-busy',
          'Your webcam appears to be in use by another application. Close other camera apps and retry.'
        );
      }
      throw new CameraError(
        'unknown',
        domErr?.message || 'Unable to access the webcam. Please check your device settings.'
      );
    }

    this.stream = stream;
    const targetVideo = videoEl ?? this.createInternalVideoElement();
    targetVideo.srcObject = stream;
    targetVideo.playsInline = true;
    targetVideo.muted = true;
    targetVideo.autoplay = true;

    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        cleanup();
        resolve();
      };
      const onError = () => {
        cleanup();
        reject(new CameraError('unknown', 'Failed to initialize webcam video playback.'));
      };
      const cleanup = () => {
        targetVideo.removeEventListener('loadedmetadata', onLoaded);
        targetVideo.removeEventListener('error', onError);
      };

      if (targetVideo.readyState >= 1) {
        resolve();
      } else {
        targetVideo.addEventListener('loadedmetadata', onLoaded);
        targetVideo.addEventListener('error', onError);
      }
    });

    try {
      await targetVideo.play();
    } catch {
      // Some browsers resolve play() asynchronously or require muted inline attributes already set
    }

    this.videoElement = targetVideo;
    return targetVideo;
  }

  public attachToVideoElement(videoEl: HTMLVideoElement): void {
    if (!this.stream) return;
    if (videoEl.srcObject !== this.stream) {
      videoEl.srcObject = this.stream;
      videoEl.playsInline = true;
      videoEl.muted = true;
      void videoEl.play().catch(() => {});
    }
  }

  public stop(): void {
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }
  }

  private createInternalVideoElement(): HTMLVideoElement {
    const video = document.createElement('video');
    video.width = 640;
    video.height = 480;
    video.playsInline = true;
    video.muted = true;
    return video;
  }
}
