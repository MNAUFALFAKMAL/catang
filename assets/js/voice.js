const SR = typeof window !== 'undefined'
  ? (window.SpeechRecognition || window.webkitSpeechRecognition || null)
  : null;

export const speechSupported = Boolean(SR);

export class VoiceCapture {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.active = false;
    this.finishing = false;
    this.stopping = false;
    this.startedAt = 0;
    this._reset();
  }

  _reset() {
    this.recognition = null;
    this.finalText = '';
    this.interimText = '';
    this.recognitionDone = true;
    this.speechUnavailable = false;
    this.networkError = false;
    this.canceled = false;
    this.stopping = false;
    this.finishing = false;
    this.active = false;
    this.stopTimer = null;
    this.finishTimer = null;
    this._audioCtx = null;
    this._analyser = null;
    this._mediaStream = null;
    this._rafId = null;
  }

  get elapsed() {
    if (!this.active || !this.startedAt) return 0;
    return Math.max(0, (performance.now() - this.startedAt) / 1000);
  }

  start() {
    if (this.active) return true;
    this._reset();
    if (!SR) {
      this.handlers.onError?.({ code: 'unsupported' });
      return false;
    }
    this.active = true;
    this.startedAt = performance.now();
    this._startRecognition();
    return true;
  }

  _emitSpeechPulse() {
    const bars = [];
    for (let i = 0; i < 15; i += 1) {
      bars.push(0.28 + Math.random() * 0.68);
    }
    this.handlers.onLevel?.(0.75, bars);
  }

  _stopMeter() {
    if (this._pulseTimer) {
      clearInterval(this._pulseTimer);
      this._pulseTimer = null;
    }
    this.handlers.onLevel?.(0, new Array(15).fill(0));
  }

  _startRecognition() {
    this.recognitionDone = true;
    if (!SR) return;

    try {
      const recognition = new SR();
      recognition.lang = 'id-ID';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;
      this.recognition = recognition;
      this.recognitionDone = false;

      recognition.onspeechstart = () => {
        if (!this.active || this.canceled) return;
        this._emitSpeechPulse();
        clearInterval(this._pulseTimer);
        this._pulseTimer = setInterval(() => {
          if (this.active && !this.canceled) this._emitSpeechPulse();
        }, 180);
      };

      recognition.onspeechend = () => {
        this._stopMeter();
      };

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const text = (result[0] && result[0].transcript) || '';
          if (result.isFinal) finalText += text;
          else interimText += text;
        }
        this.finalText = finalText.trim();
        this.interimText = interimText.trim();
        if (this.finalText || this.interimText) this._emitSpeechPulse();
        this.handlers.onTranscript?.({ final: this.finalText, interim: this.interimText });
      };

      recognition.onerror = (event) => {
        const code = (event && event.error) || 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') this.speechUnavailable = true;
        if (code === 'network') this.networkError = true;
        if (code !== 'aborted' && code !== 'no-speech') {
          this.handlers.onSpeechError?.({ code });
        }
      };

      recognition.onend = () => {
        this.recognitionDone = true;
        if (this.active && !this.stopping && !this.canceled) {
          this.stop();
        } else {
          this._maybeFinish();
        }
      };

      recognition.start();
    } catch {
      this.recognition = null;
      this.recognitionDone = true;
      this.handlers.onSpeechError?.({ code: 'start-failed' });
      this._maybeFinish();
    }
  }

  stop() {
    if (!this.active || this.stopping) return;
    this.stopping = true;

    try {
      this.recognition?.stop();
    } catch {
      // Recognition may already be inactive.
    }

    clearTimeout(this.stopTimer);
    this.stopTimer = setTimeout(() => {
      if (!this.active || this.finishing) return;
      try {
        this.recognition?.abort();
      } catch {
        // Ignore.
      }
      this.recognitionDone = true;
      this.finishTimer = setTimeout(() => this._finishNow(), 400);
      this._maybeFinish();
    }, 1100);

    this._maybeFinish();
  }

  _maybeFinish() {
    if (!this.active || this.finishing) return;
    if (this.recognition && !this.recognitionDone) return;
    this._finishNow();
  }

  _finishNow() {
    if (!this.active || this.finishing) return;
    this.finishing = true;
    clearTimeout(this.stopTimer);
    clearTimeout(this.finishTimer);

    const result = {
      transcript: (this.finalText || this.interimText || '').trim(),
      speechSupported,
      speechUnavailable: this.speechUnavailable,
      networkError: this.networkError,
    };

    this._cleanup();
    if (!this.canceled) this.handlers.onComplete?.(result);
  }

  cancel() {
    this.canceled = true;
    clearTimeout(this.stopTimer);
    clearTimeout(this.finishTimer);
    try {
      this.recognition?.abort();
    } catch {
      // Ignore.
    }
    this._cleanup();
  }

  _cleanup() {
    this._stopMeter();
    this.recognition = null;
    this.active = false;
    this.stopping = false;
  }
}
