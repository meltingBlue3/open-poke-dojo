export function fail(statusCode = 400): never {
  throw Object.assign(Error("Request refused"), { statusCode });
}
