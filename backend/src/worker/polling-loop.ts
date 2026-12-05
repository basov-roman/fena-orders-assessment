import { Logger } from '@nestjs/common';

/**
 * Runs `task` repeatedly with a pause between runs. Unlike setInterval, runs never overlap, an error
 * does not stop the loop, and when a run reports a full batch the next one starts immediately (drain mode).
 */
export class PollingLoop {
  private timer: NodeJS.Timeout | undefined;
  private current: Promise<void> | undefined;
  private stopped = true;

  constructor(
    private readonly name: string,
    private readonly intervalMs: number,
    private readonly batchSize: number,
    private readonly task: () => Promise<number>,
    private readonly logger: Logger,
  ) {}

  start(): void {
    this.stopped = false;
    this.schedule(0);
  }

  async stop(): Promise<void> {
    this.stopped = true;
    clearTimeout(this.timer);
    await this.current;
  }

  private schedule(delayMs: number): void {
    if (this.stopped) return;
    this.timer = setTimeout(() => {
      this.current = this.tick();
    }, delayMs);
  }

  private async tick(): Promise<void> {
    let processed = 0;
    try {
      processed = await this.task();
    } catch (error) {
      this.logger.error(`${this.name} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.schedule(processed >= this.batchSize ? 0 : this.intervalMs);
  }
}
