export function androidShellArgument(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}
