import { useEffect, useRef, useState } from "react"
import type Hls from "hls.js"
import { Loader2, Play, RotateCcw } from "lucide-react"

interface DemoVideoPlayerProps {
  src: string
  poster: string
  title: string
  durationLabel?: string
  qualityLabel?: string
}

export function DemoVideoPlayer({
  src,
  poster,
  title,
  durationLabel = "02:14",
  qualityLabel = "1080p60",
}: DemoVideoPlayerProps) {
  const [isActivated, setIsActivated] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const handleActivate = () => {
    setErrorMessage(null)
    setIsLoading(true)
    setIsActivated(true)
  }

  const handleRetry = () => {
    setErrorMessage(null)
    setIsLoading(true)
    setAttempt((prev) => prev + 1)
  }

  useEffect(() => {
    if (!isActivated) return
    const video = videoRef.current
    if (!video) return

    let cancelled = false
    let hlsInstance: Hls | null = null
    let nativeErrorHandler: (() => void) | null = null

    const handleReady = () => {
      if (!cancelled) {
        setIsLoading(false)
      }
    }

    video.addEventListener("canplay", handleReady)
    video.addEventListener("playing", handleReady)

    const startPlayback = async () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        nativeErrorHandler = () => {
          if (!cancelled) {
            setIsLoading(false)
            setErrorMessage("Unable to load the video stream. Please check your connection and try again.")
          }
        }
        video.addEventListener("error", nativeErrorHandler)
        video.src = src
        video.play().catch(() => {
          if (!cancelled) {
            setIsLoading(false)
          }
        })
        return
      }

      try {
        const { default: HlsCtor } = await import("hls.js")
        if (cancelled) return

        if (!HlsCtor.isSupported()) {
          setIsLoading(false)
          setErrorMessage("HLS video streaming is not supported in this browser.")
          return
        }

        const hls = new HlsCtor({
          maxBufferLength: 15,
          maxMaxBufferLength: 30,
        })
        hlsInstance = hls

        let retriedNetwork = false
        let retriedMedia = false

        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          if (cancelled) return
          video.play().catch(() => {
            if (!cancelled) {
              setIsLoading(false)
            }
          })
        })

        hls.on(HlsCtor.Events.ERROR, (_event, data) => {
          if (cancelled || !data.fatal) return
          if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR && !retriedNetwork) {
            retriedNetwork = true
            hls.startLoad()
            return
          }
          if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR && !retriedMedia) {
            retriedMedia = true
            hls.recoverMediaError()
            return
          }
          setIsLoading(false)
          setErrorMessage("Unable to load the video stream. Please try again.")
        })

        hls.loadSource(src)
        hls.attachMedia(video)
      } catch {
        if (!cancelled) {
          setIsLoading(false)
          setErrorMessage("Failed to initialize the video player. Please try again.")
        }
      }
    }

    void startPlayback()

    return () => {
      cancelled = true
      video.removeEventListener("canplay", handleReady)
      video.removeEventListener("playing", handleReady)
      if (nativeErrorHandler) {
        video.removeEventListener("error", nativeErrorHandler)
      }
      if (hlsInstance) {
        hlsInstance.destroy()
        hlsInstance = null
      }
      video.pause()
      video.removeAttribute("src")
      video.load()
    }
  }, [isActivated, src, attempt])

  if (!isActivated) {
    return (
      <div className="demo-video-stage">
        <button
          type="button"
          className="demo-video-facade"
          onClick={handleActivate}
          aria-label={`Play ${title} (${durationLabel})`}
        >
          <img
            src={poster}
            alt={title}
            loading="lazy"
            decoding="async"
            width={1280}
            height={720}
            className="demo-video-poster"
          />
          <span className="demo-video-scrim" aria-hidden="true" />
          <span className="demo-play-trigger" aria-hidden="true">
            <span className="demo-play-button">
              <Play className="demo-play-icon" fill="currentColor" />
            </span>
            <span className="demo-play-caption">Play Walkthrough</span>
          </span>
          <span className="demo-video-badges" aria-hidden="true">
            <span>{durationLabel}</span>
            <span className="demo-badge-dot">·</span>
            <span>{qualityLabel}</span>
          </span>
        </button>
      </div>
    )
  }

  return (
    <div className="demo-video-stage">
      <video
        ref={videoRef}
        controls
        autoPlay
        playsInline
        poster={poster}
        className="demo-video-element"
        aria-label={title}
      />
      {isLoading && !errorMessage && (
        <div className="demo-video-status" role="status" aria-live="polite">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Loading video stream...</span>
        </div>
      )}
      {errorMessage && (
        <div className="demo-video-error" role="alert">
          <p>{errorMessage}</p>
          <button type="button" className="demo-retry-button" onClick={handleRetry}>
            <RotateCcw className="w-4 h-4" />
            <span>Retry</span>
          </button>
        </div>
      )}
    </div>
  )
}
