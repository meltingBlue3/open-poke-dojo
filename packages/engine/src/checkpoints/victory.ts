export interface VictoryFacts {
  P: boolean;
  Q: boolean;
  X: boolean;
  Y: boolean;
}
export function victory({ P, Q, X, Y }: VictoryFacts) {
  const a = Number(P) + Number(Y),
    b = Number(Q) + Number(X);
  return a > b ? "A" : b > a ? "B" : a ? "draw" : "continue";
}
