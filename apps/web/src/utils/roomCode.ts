export function normalizeRoomCode(input: string) {
  return input.trim().replace(/^(\d{3})(\d{3})$/, "$1-$2");
}
