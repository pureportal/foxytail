export const namingProblemText: Record<string, (detail: string | null | undefined) => string> = {
  unknown_token: (detail) => `{${detail}} is not available here.`,
  unclosed_token: () => "A token is missing its closing }.",
  unbalanced_section: () => "A < section is not closed with >.",
  illegal_character: (detail) => `${detail} cannot be used in file names.`,
  invalid_padding: (detail) => `:${detail} is not valid padding. Use zeros, like {season:00}.`,
  missing_token: (detail) =>
    detail === "episodes"
      ? "Add {episodes}, or {season} and {episode}, outside any < > section."
      : `Add {${detail}} outside any < > section.`,
  path_separator: () => "Folder names cannot contain /. Use / in the file name instead.",
};
