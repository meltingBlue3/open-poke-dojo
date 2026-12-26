export class Unresolved extends Error {
  constructor(
    readonly step: string,
    readonly sources: string[] = [],
  ) {
    super(step);
  }
}
