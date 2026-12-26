/**
 * How long each question has been on screen. The total only grows and is sent with every answer; the
 * server keeps the largest value, so a resent answer or a second device cannot count time twice.
 */
export class QuestionClock {
  readonly #spentMs = new Map<string, number>()
  #shown: { id: string; sinceMs: number } | null = null

  /** Time the server already knows from an earlier visit; counting goes on from it. */
  seed(secondsByQuestion: Readonly<Record<string, number>>) {
    for (const [id, seconds] of Object.entries(secondsByQuestion)) {
      if (!this.#spentMs.has(id)) this.#spentMs.set(id, seconds * 1000)
    }
  }

  /** `null` while nobody is looking: the exam is paused, the tab is hidden or closed. */
  show(questionId: string | null, nowMs: number) {
    if (this.#shown?.id === questionId) return
    if (this.#shown) this.#spentMs.set(this.#shown.id, this.#totalMs(this.#shown.id, nowMs))
    this.#shown = questionId === null ? null : { id: questionId, sinceMs: nowMs }
  }

  seconds(questionId: string, nowMs: number): number {
    return Math.round(this.#totalMs(questionId, nowMs) / 1000)
  }

  #totalMs(questionId: string, nowMs: number): number {
    const running = this.#shown?.id === questionId ? Math.max(0, nowMs - this.#shown.sinceMs) : 0
    return (this.#spentMs.get(questionId) ?? 0) + running
  }
}
