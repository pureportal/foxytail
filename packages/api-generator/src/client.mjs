const methods = new Set(["get", "post", "put", "patch", "delete"]);

export function generateClient(schema) {
  const functions = [];
  for (const [route, routes] of Object.entries(schema.paths)) {
    if (!route.startsWith("/api/v1/")) continue;
    for (const [method, operation] of Object.entries(routes)) {
      if (!methods.has(method)) continue;
      const success = Object.entries(operation.responses).find(([status]) =>
        /^2\d\d$/.test(status),
      );
      if (!success) throw new Error(`Missing successful response for ${route}`);
      const [status, response] = success;
      if (status !== "204" && !response.content?.["application/json"]) continue;
      if (operation.requestBody && !operation.requestBody.content?.["application/json"]) continue;
      const id = operation.operationId;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(id))
        throw new Error(`Invalid operation ID for ${route}`);
      const type = `operations[${JSON.stringify(id)}]`;
      const parameters = operation.parameters ?? [];
      const path = parameters.filter((parameter) => parameter.in === "path");
      const query = parameters.filter((parameter) => parameter.in === "query");
      const signature = ["api: Api"];
      if (path.length) signature.push(`parameters: ${type}["parameters"]["path"]`);
      if (operation.requestBody) {
        signature.push(
          `body${operation.requestBody.required ? "" : "?"}: NonNullable<${type}["requestBody"]>["content"]["application/json"]`,
        );
      }
      if (query.length) {
        signature.push(
          `query${query.some((parameter) => parameter.required) ? "" : "?"}: ${type}["parameters"]["query"]`,
        );
      }
      signature.push("options?: RequestOptions");
      const result =
        status === "204"
          ? "void"
          : `${type}["responses"][${status}]["content"]["application/json"]`;
      let pathExpression = JSON.stringify(route);
      for (const parameter of path) {
        pathExpression += `.replace(${JSON.stringify(`{${parameter.name}}`)}, encodeURIComponent(String(parameters[${JSON.stringify(parameter.name)}])))`;
      }
      const lines = [
        `export function ${id}(${signature.join(", ")}): Promise<${result}> {`,
        `const route = ${pathExpression};`,
      ];
      if (query.length) {
        lines.push(
          "const search = new URLSearchParams();",
          "for (const [name, value] of Object.entries(query ?? {})) {",
          "if (value !== undefined && value !== null) search.set(name, String(value));",
          "}",
        );
      }
      lines.push(
        `return api.request<${result}>(${query.length ? "search.size ? `${route}?${search}` : route" : "route"}, ${JSON.stringify(method.toUpperCase())}, ${operation.requestBody ? "body" : "undefined"}, options);`,
        "}",
      );
      functions.push({ id, source: lines.join("\n") });
    }
  }
  functions.sort((first, second) => first.id.localeCompare(second.id, "en"));
  return `import type { operations } from "@foxytail/contracts";\nimport type { Api, RequestOptions } from "./index.ts";\n\n${functions.map((operation) => operation.source).join("\n\n")}\n`;
}
