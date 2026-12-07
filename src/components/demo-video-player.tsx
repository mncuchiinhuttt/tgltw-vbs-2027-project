import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react"
import type Hls from "hls.js"
import {
  Loader2,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react"

interface DemoVideoPlayerProps {
  src: string
  poster: string
  title: string
  durationLabel?: string
  qualityLabel?: string
  initialDurationSeconds?: number
}

interface WebkitHTMLVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void
  webkitDisplayingFullscreen?: boolean
}

interface WebkitHTMLElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2, 0.75] as const

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "00:00"
  const totalSeconds = Math.floor(seconds)
  const mins = Math.floor(totalSeconds / 60)
  const secs = totalSeconds % 60
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function DemoVideoPlayer({
  src,
  poster,
  title,
  durationLabel = "02:14",
  qualityLabel = "1080p60",
  initialDurationSeconds = 133.9,
}: DemoVideoPlayerProps) {
  const shellRef = useRef<HTMLDivElement | null>(null)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const timelineRef = useRef<HTMLDivElement | null>(null)
  const pendingSeekRef = useRef<number | null>(null)
  const isScrubbingRef = useRef(false)
  const hideTimerRef = useRef<number | null>(null)
  const isPlayingRef = useRef(false)
  const isFullscreenRef = useRef(false)

  const [isActivated, setIsActivated] = useState(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isEnded, setIsEnded] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(initialDurationSeconds)
  const [bufferedEnd, setBufferedEnd] = useState(0)

  const [volume, setVolume] = useState(1)
  const [isMuted, setIsMuted] = useState(false)
  const [playbackRate, setPlaybackRate] = useState<number>(1)

  const [isScrubbing, setIsScrubbing] = useState(false)
  const [hoverTime, setHoverTime] = useState<number | null>(null)
  const [hoverPercent, setHoverPercent] = useState(0)

  const [isFullscreen, setIsFullscreen] = useState(false)
  const [controlsVisible, setControlsVisible] = useState(true)

  isPlayingRef.current = isPlaying
  isFullscreenRef.current = isFullscreen

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }, [])

  const scheduleAutoHide = useCallback(() => {
    clearHideTimer()
    setControlsVisible(true)
    if (isFullscreenRef.current && isPlayingRef.current && !isScrubbingRef.current) {
      hideTimerRef.current = window.setTimeout(() => {
        setControlsVisible(false)
      }, 2500)
    }
  }, [clearHideTimer])

  const activateStream = useCallback((initialSeek: number | null = null) => {
    if (initialSeek !== null) {
      pendingSeekRef.current = initialSeek
    }
    setErrorMessage(null)
    setIsBuffering(true)
    setIsEnded(false)
    setIsActivated(true)
  }, [])

  const handleRetry = useCallback(() => {
    setErrorMessage(null)
    setIsBuffering(true)
    setAttempt((prev) => prev + 1)
  }, [])

  const togglePlayPause = useCallback(() => {
    scheduleAutoHide()
    if (!isActivated) {
      activateStream(null)
      return
    }
    const video = videoRef.current
    if (!video) return

    if (video.paused || video.ended) {
      if (video.ended) {
        video.currentTime = 0
      }
      video.play().catch(() => {
        setIsBuffering(false)
      })
    } else {
      video.pause()
    }
  }, [activateStream, isActivated, scheduleAutoHide])

  const seekToTime = useCallback(
    (targetTime: number) => {
      const safeDuration = duration > 0 ? duration : initialDurationSeconds
      const clamped = clamp(targetTime, 0, safeDuration)
      setCurrentTime(clamped)
      setIsEnded(clamped >= safeDuration - 0.1)
      scheduleAutoHide()

      if (!isActivated) {
        activateStream(clamped)
        return
      }

      const video = videoRef.current
      if (!video) return
      if (video.readyState >= 1) {
        video.currentTime = clamped
      } else {
        pendingSeekRef.current = clamped
      }
    },
    [activateStream, duration, initialDurationSeconds, isActivated, scheduleAutoHide],
  )

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const baseTime = videoRef.current && isActivated ? videoRef.current.currentTime : currentTime
      seekToTime(baseTime + deltaSeconds)
    },
    [currentTime, isActivated, seekToTime],
  )

  const toggleMute = useCallback(() => {
    scheduleAutoHide()
    setIsMuted((prevMuted) => {
      const nextMuted = !prevMuted
      if (!nextMuted && volume === 0) {
        setVolume(0.75)
      }
      return nextMuted
    })
  }, [scheduleAutoHide, volume])

  const handleVolumeChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const nextVol = clamp(Number(event.target.value), 0, 1)
      setVolume(nextVol)
      setIsMuted(nextVol === 0)
      scheduleAutoHide()
    },
    [scheduleAutoHide],
  )

  const cycleSpeed = useCallback(() => {
    scheduleAutoHide()
    setPlaybackRate((prev) => {
      const index = SPEED_OPTIONS.indexOf(prev as (typeof SPEED_OPTIONS)[number])
      return SPEED_OPTIONS[(index + 1) % SPEED_OPTIONS.length]
    })
  }, [scheduleAutoHide])

  const toggleFullscreen = useCallback(async () => {
    const doc = document as WebkitDocument
    const shell = shellRef.current as WebkitHTMLElement | null
    const video = videoRef.current as WebkitHTMLVideoElement | null

    try {
      const activeFullscreen = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
      if (activeFullscreen) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen()
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen()
        }
        return
      }

      if (shell?.requestFullscreen) {
        await shell.requestFullscreen()
      } else if (shell?.webkitRequestFullscreen) {
        await shell.webkitRequestFullscreen()
      } else if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen()
      }
    } catch {
      if (video?.webkitEnterFullscreen) {
        try {
          video.webkitEnterFullscreen()
        } catch {
          // Ignore unsupported fullscreen environments cleanly
        }
      }
    }
  }, [])

  // Sync volume & mute to <video> without tearing down HLS instance
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.volume = volume
    video.muted = isMuted
  }, [isActivated, volume, isMuted])

  // Sync playbackRate to <video> without tearing down HLS instance
  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    video.playbackRate = playbackRate
  }, [isActivated, playbackRate])

  // Track fullscreen changes & control auto-hide lifecycle
  useEffect(() => {
    const handleFullscreenChange = () => {
      const doc = document as WebkitDocument
      const active = Boolean(doc.fullscreenElement ?? doc.webkitFullscreenElement)
      setIsFullscreen(active)
      if (!active) {
        clearHideTimer()
        setControlsVisible(true)
      } else {
        scheduleAutoHide()
      }
    }

    document.addEventListener("fullscreenchange", handleFullscreenChange)
    document.addEventListener("webkitfullscreenchange", handleFullscreenChange)
    return () => {
      clearHideTimer()
      document.removeEventListener("fullscreenchange", handleFullscreenChange)
      document.removeEventListener("webkitfullscreenchange", handleFullscreenChange)
    }
  }, [clearHideTimer, scheduleAutoHide])

  useEffect(() => {
    if (isFullscreen && isPlaying && !isScrubbing) {
      scheduleAutoHide()
    } else {
      clearHideTimer()
      setControlsVisible(true)
    }
  }, [clearHideTimer, isFullscreen, isPlaying, isScrubbing, scheduleAutoHide])

  // On-demand HLS initialization & <video> event listeners
  useEffect(() => {
    if (!isActivated) return
    const video = videoRef.current
    if (!video) return

    let cancelled = false
    let hlsInstance: Hls | null = null
    let nativeErrorHandler: (() => void) | null = null

    video.volume = volume
    video.muted = isMuted
    video.playbackRate = playbackRate

    const applyPendingSeek = () => {
      if (pendingSeekRef.current !== null && video.readyState >= 1) {
        const target = pendingSeekRef.current
        pendingSeekRef.current = null
        video.currentTime = target
      }
    }

    const updateBuffered = () => {
      if (cancelled || video.buffered.length === 0) return
      const now = video.currentTime
      for (let i = 0; i < video.buffered.length; i += 1) {
        const start = video.buffered.start(i)
        const end = video.buffered.end(i)
        if (now >= start - 0.5 && now <= end) {
          setBufferedEnd(end)
          return
        }
      }
      setBufferedEnd(video.buffered.end(video.buffered.length - 1))
    }

    const onLoadedMetadata = () => {
      if (cancelled) return
      if (Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration)
      }
      applyPendingSeek()
      updateBuffered()
    }

    const onDurationChange = () => {
      if (!cancelled && Number.isFinite(video.duration) && video.duration > 0) {
        setDuration(video.duration)
      }
    }

    const onTimeUpdate = () => {
      if (cancelled || isScrubbingRef.current) return
      setCurrentTime(video.currentTime)
      if (!video.paused && video.readyState >= 3) {
        setIsBuffering(false)
      }
      updateBuffered()
    }

    const onPlay = () => {
      if (cancelled) return
      setIsPlaying(true)
      setIsEnded(false)
    }

    const onPause = () => {
      if (cancelled) return
      setIsPlaying(false)
    }

    const onEnded = () => {
      if (cancelled) return
      setIsPlaying(false)
      setIsEnded(true)
      setIsBuffering(false)
    }

    const onWaiting = () => {
      if (!cancelled) setIsBuffering(true)
    }

    const onReady = () => {
      if (cancelled) return
      applyPendingSeek()
      setIsBuffering(false)
      updateBuffered()
    }

    const onVolumeChange = () => {
      if (cancelled) return
      setVolume(video.volume)
      setIsMuted(video.muted || video.volume === 0)
    }

    const onRateChange = () => {
      if (!cancelled) setPlaybackRate(video.playbackRate)
    }

    video.addEventListener("loadedmetadata", onLoadedMetadata)
    video.addEventListener("durationchange", onDurationChange)
    video.addEventListener("timeupdate", onTimeUpdate)
    video.addEventListener("progress", updateBuffered)
    video.addEventListener("play", onPlay)
    video.addEventListener("pause", onPause)
    video.addEventListener("ended", onEnded)
    video.addEventListener("waiting", onWaiting)
    video.addEventListener("canplay", onReady)
    video.addEventListener("playing", onReady)
    video.addEventListener("volumechange", onVolumeChange)
    video.addEventListener("ratechange", onRateChange)

    const startPlayback = async () => {
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        nativeErrorHandler = () => {
          if (!cancelled) {
            setIsBuffering(false)
            setIsPlaying(false)
            setErrorMessage("Unable to load the video stream. Please check your connection and try again.")
          }
        }
        video.addEventListener("error", nativeErrorHandler)
        video.src = src
        video.play().catch(() => {
          if (!cancelled) {
            setIsBuffering(false)
          }
        })
        return
      }

      try {
        const { default: HlsCtor } = await import("hls.js")
        if (cancelled) return

        if (!HlsCtor.isSupported()) {
          setIsBuffering(false)
          setErrorMessage("HLS video streaming is not supported in this browser.")
          return
        }

        const hls = new HlsCtor({
          maxBufferLength: 15,
          maxMaxBufferLength: 30,
          nudgeMaxRetry: 5,
        })
        hlsInstance = hls

        let retriedNetwork = false
        let retriedMedia = false

        hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          if (cancelled) return
          applyPendingSeek()
          video.play().catch(() => {
            if (!cancelled) {
              setIsBuffering(false)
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
          setIsBuffering(false)
          setIsPlaying(false)
          setErrorMessage("Unable to load the video stream. Please try again.")
        })

        hls.loadSource(src)
        hls.attachMedia(video)
      } catch {
        if (!cancelled) {
          setIsBuffering(false)
          setIsPlaying(false)
          setErrorMessage("Failed to initialize the video player. Please try again.")
        }
      }
    }

    void startPlayback()

    return () => {
      cancelled = true
      video.removeEventListener("loadedmetadata", onLoadedMetadata)
      video.removeEventListener("durationchange", onDurationChange)
      video.removeEventListener("timeupdate", onTimeUpdate)
      video.removeEventListener("progress", updateBuffered)
      video.removeEventListener("play", onPlay)
      video.removeEventListener("pause", onPause)
      video.removeEventListener("ended", onEnded)
      video.removeEventListener("waiting", onWaiting)
      video.removeEventListener("canplay", onReady)
      video.removeEventListener("playing", onReady)
      video.removeEventListener("volumechange", onVolumeChange)
      video.removeEventListener("ratechange", onRateChange)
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
    // Intentionally omit volume/isMuted/playbackRate so changing them never reloads HLS
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActivated, src, attempt])

  const getTimelineRatio = useCallback((clientX: number): number => {
    const track = timelineRef.current
    if (!track) return 0
    const rect = track.getBoundingClientRect()
    if (rect.width <= 0) return 0
    return clamp((clientX - rect.left) / rect.width, 0, 1)
  }, [])

  const handleTimelinePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      isScrubbingRef.current = true
      setIsScrubbing(true)

      const ratio = getTimelineRatio(event.clientX)
      const safeDuration = duration > 0 ? duration : initialDurationSeconds
      const targetTime = ratio * safeDuration

      setCurrentTime(targetTime)
      setHoverTime(targetTime)
      setHoverPercent(clamp(ratio * 100, 6, 94))
      scheduleAutoHide()
    },
    [duration, getTimelineRatio, initialDurationSeconds, scheduleAutoHide],
  )

  const handleTimelinePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const ratio = getTimelineRatio(event.clientX)
      const safeDuration = duration > 0 ? duration : initialDurationSeconds
      const targetTime = ratio * safeDuration

      setHoverTime(targetTime)
      setHoverPercent(clamp(ratio * 100, 6, 94))

      if (isScrubbingRef.current) {
        setCurrentTime(targetTime)
      }
    },
    [duration, getTimelineRatio, initialDurationSeconds],
  )

  const commitScrub = useCallback(
    (clientX: number) => {
      if (!isScrubbingRef.current) return
      isScrubbingRef.current = false
      setIsScrubbing(false)

      const ratio = getTimelineRatio(clientX)
      const safeDuration = duration > 0 ? duration : initialDurationSeconds
      seekToTime(ratio * safeDuration)
    },
    [duration, getTimelineRatio, initialDurationSeconds, seekToTime],
  )

  const handleTimelinePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
      commitScrub(event.clientX)
    },
    [commitScrub],
  )

  const handleTimelinePointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    isScrubbingRef.current = false
    setIsScrubbing(false)
  }, [])

  const handleTimelinePointerLeave = useCallback(() => {
    if (!isScrubbingRef.current) {
      setHoverTime(null)
    }
  }, [])

  const handleTimelineKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      const safeDuration = duration > 0 ? duration : initialDurationSeconds
      switch (event.key) {
        case "ArrowLeft":
          event.preventDefault()
          seekBy(-5)
          break
        case "ArrowRight":
          event.preventDefault()
          seekBy(5)
          break
        case "PageDown":
          event.preventDefault()
          seekBy(-15)
          break
        case "PageUp":
          event.preventDefault()
          seekBy(15)
          break
        case "Home":
          event.preventDefault()
          seekToTime(0)
          break
        case "End":
          event.preventDefault()
          seekToTime(safeDuration)
          break
        default:
          break
      }
    },
    [duration, initialDurationSeconds, seekBy, seekToTime],
  )

  const handleShellKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      const isSliderTarget = target?.getAttribute("role") === "slider" || target?.tagName === "INPUT"
      const isInteractiveButton = target?.tagName === "BUTTON" || target?.tagName === "A"

      switch (event.key) {
        case "k":
        case "K":
          event.preventDefault()
          togglePlayPause()
          break
        case " ":
          if (!isInteractiveButton && !isSliderTarget) {
            event.preventDefault()
            togglePlayPause()
          }
          break
        case "m":
        case "M":
          event.preventDefault()
          toggleMute()
          break
        case "f":
        case "F":
          event.preventDefault()
          void toggleFullscreen()
          break
        case "j":
        case "J":
          event.preventDefault()
          seekBy(-10)
          break
        case "l":
        case "L":
          event.preventDefault()
          seekBy(10)
          break
        case "ArrowLeft":
          if (!isSliderTarget) {
            event.preventDefault()
            seekBy(-5)
          }
          break
        case "ArrowRight":
          if (!isSliderTarget) {
            event.preventDefault()
            seekBy(5)
          }
          break
        default:
          break
      }
    },
    [seekBy, toggleFullscreen, toggleMute, togglePlayPause],
  )

  const safeDuration = duration > 0 ? duration : initialDurationSeconds
  const progressRatio = safeDuration > 0 ? clamp(currentTime / safeDuration, 0, 1) : 0
  const bufferedRatio = safeDuration > 0 ? clamp(bufferedEnd / safeDuration, 0, 1) : 0
  const effectiveVolume = isMuted ? 0 : volume
  const volumePercent = Math.round(effectiveVolume * 100)

  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2

  return (
    <div
      ref={shellRef}
      className={`demo-player-shell${isFullscreen ? " is-fullscreen" : ""}${
        isFullscreen && !controlsVisible ? " is-controls-hidden" : ""
      }`}
      tabIndex={0}
      role="region"
      aria-label={`${title} video player`}
      onKeyDown={handleShellKeyDown}
      onPointerMove={scheduleAutoHide}
      onPointerDown={scheduleAutoHide}
      onFocus={scheduleAutoHide}
    >
      <div className="demo-video-stage">
        {!isActivated ? (
          <button
            type="button"
            className="demo-video-facade"
            onClick={() => activateStream(null)}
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
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              poster={poster}
              className="demo-video-element"
              aria-label={title}
              onClick={togglePlayPause}
              onDoubleClick={() => void toggleFullscreen()}
            />

            {!isPlaying && !isBuffering && !isScrubbing && !errorMessage && (
              <div className="demo-paused-badge" aria-hidden="true">
                {isEnded ? (
                  <RotateCcw className="w-6 h-6" />
                ) : (
                  <Play className="w-6 h-6 ml-0.5" fill="currentColor" />
                )}
              </div>
            )}

            {isBuffering && !errorMessage && (
              <div className="demo-video-status" role="status" aria-live="polite">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Buffering stream...</span>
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
          </>
        )}
      </div>

      <div
        className={`demo-controls-dock${isScrubbing ? " is-scrubbing" : ""}`}
        aria-label="Video player controls"
      >
        <div
          ref={timelineRef}
          className="demo-timeline-wrap"
          role="slider"
          tabIndex={0}
          aria-label="Seek video timeline"
          aria-valuemin={0}
          aria-valuemax={Math.round(safeDuration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatTime(currentTime)} of ${formatTime(safeDuration)}`}
          onPointerDown={handleTimelinePointerDown}
          onPointerMove={handleTimelinePointerMove}
          onPointerUp={handleTimelinePointerUp}
          onPointerCancel={handleTimelinePointerCancel}
          onPointerLeave={handleTimelinePointerLeave}
          onKeyDown={handleTimelineKeyDown}
        >
          {hoverTime !== null && (
            <div
              className="demo-timeline-tooltip"
              style={{ left: `${hoverPercent}%` }}
              aria-hidden="true"
            >
              {formatTime(hoverTime)}
            </div>
          )}
          <div className="demo-timeline-track">
            <div
              className="demo-timeline-buffered"
              style={{ width: `${bufferedRatio * 100}%` }}
            />
            <div
              className="demo-timeline-progress"
              style={{ width: `${progressRatio * 100}%` }}
            />
            <div
              className="demo-timeline-thumb"
              style={{ left: `${progressRatio * 100}%` }}
            />
          </div>
        </div>

        <div className="demo-controls-row">
          <div className="demo-controls-group">
            <button
              type="button"
              className="demo-ctrl-play"
              onClick={togglePlayPause}
              aria-label={isPlaying ? "Pause video" : isEnded ? "Replay video" : "Play video"}
              title={isPlaying ? "Pause (K)" : isEnded ? "Replay (K)" : "Play (K)"}
            >
              {isPlaying ? (
                <Pause className="w-4 h-4" fill="currentColor" />
              ) : isEnded ? (
                <RotateCcw className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 ml-0.5" fill="currentColor" />
              )}
            </button>

            <button
              type="button"
              className="demo-ctrl-btn demo-ctrl-skip"
              onClick={() => seekBy(-10)}
              aria-label="Rewind 10 seconds"
              title="Back 10s (J)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>

            <button
              type="button"
              className="demo-ctrl-btn demo-ctrl-skip"
              onClick={() => seekBy(10)}
              aria-label="Forward 10 seconds"
              title="Forward 10s (L)"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>10s</span>
            </button>

            <div className="demo-timecode" aria-label="Playback time">
              <span className="demo-timecode-current">{formatTime(currentTime)}</span>
              <span className="demo-timecode-sep">/</span>
              <span className="demo-timecode-total">{formatTime(safeDuration)}</span>
            </div>
          </div>

          <div className="demo-controls-group">
            <div className="demo-volume-group">
              <button
                type="button"
                className="demo-ctrl-btn"
                onClick={toggleMute}
                aria-label={effectiveVolume === 0 ? "Unmute audio" : "Mute audio"}
                title={effectiveVolume === 0 ? "Unmute (M)" : "Mute (M)"}
              >
                <VolumeIcon className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={effectiveVolume}
                onChange={handleVolumeChange}
                className="demo-volume-slider"
                aria-label="Audio volume"
                style={{ ["--vol-pct" as string]: `${volumePercent}%` }}
              />
            </div>

            <button
              type="button"
              className={`demo-ctrl-speed${playbackRate !== 1 ? " is-active" : ""}`}
              onClick={cycleSpeed}
              aria-label={`Playback speed ${playbackRate}x, click to change`}
              title="Change playback speed"
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              className="demo-ctrl-btn"
              onClick={() => void toggleFullscreen()}
              aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={isFullscreen ? "Exit fullscreen (F)" : "Fullscreen (F)"}
            >
              {isFullscreen ? (
                <Minimize className="w-4 h-4" />
              ) : (
                <Maximize className="w-4 h-4" />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
