import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import { movieFilters, movieSearch, seriesFilters, seriesSearch } from "../apps/web/src/routes.ts";
import { titleSorts } from "../packages/features/src/title-filters.ts";
import { Movies } from "../packages/features/src/movies.ts";
import { TelevisionLibrary } from "../packages/features/src/television-library.ts";

test("every order survives links, reload state and paginated requests", async () => {
  for (const [sort, choice] of Object.entries(titleSorts)) {
    for (const order of ["asc", "desc"] as const) {
      const search = `?sort=${sort}&order=${order}&genre=Drama&tag=space`;
      const movies = movieFilters(search);
      const series = seriesFilters(search);
      assert.equal(movies.sort, sort);
      assert.equal(series.sort, sort);
      assert.equal(movies.order, order);
      assert.equal(series.order, order);
      assert.equal(movieFilters(`?sort=${sort}`).order, choice.order);
      assert.deepEqual(movieFilters(movieSearch("", movies)), movies);
      assert.deepEqual(seriesFilters(seriesSearch("", series)), series);
      const paths: string[] = [];
      const api = {
        request: async (path: string) => {
          paths.push(path);
          return { items: [], next_cursor: path.includes("cursor=") ? null : "next" };
        },
        sessionClient: () => api,
      } as unknown as Api;
      const movieModel = new Movies(api);
      await movieModel.refresh("", movies);
      await movieModel.more("movies");
      const seriesModel = new TelevisionLibrary(api, false);
      await seriesModel.refresh("", series);
      await seriesModel.moreSeries();
      for (const path of paths) {
        const params = new URL(path, "https://foxytail.test").searchParams;
        assert.equal(params.get("sort"), sort);
        assert.equal(params.get("order"), order);
        assert.deepEqual(JSON.parse(params.get("genres")!), ["Drama"]);
      }
      assert.equal(paths.filter((path) => path.endsWith("cursor=next")).length, 2);
    }
  }
});
