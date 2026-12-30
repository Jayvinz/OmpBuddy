/** Monotonic token that cancels older in-flight CLI starts when a stop or newer start begins. */
export class CliStartToken {
  private value = 0;

  next(): number {
    this.value += 1;
    return this.value;
  }

  isCurrent(token: number): boolean {
    return token === this.value;
  }
}
