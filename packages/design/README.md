# Foxytail design

`@foxytail/design` owns the platform-independent theme contract, presets, validation, contrast calculations, and layout metrics. Web and Windows consume it through CSS custom properties; Android and TV consume the same values through reactive React Native styles.

Export a theme from Appearance, edit its JSON, and import it on another client. Web and Windows transfer JSON files; Android and TV expose the same JSON in a text editor for copying and pasting. Themes use the current `version: 1` schema. Appearance is stored locally per browser origin or native installation.

| Field               | Values                                                                                                 |
| ------------------- | ------------------------------------------------------------------------------------------------------ |
| `name`              | 1–60 characters                                                                                        |
| `mode`              | `dark`, `light`                                                                                        |
| `colors`            | `background`, `surface`, `raised`, `text`, `muted`, `accent`, `border`, `danger`, `success`, `warning` |
| `layout.navigation` | `sidebar`, `top`                                                                                       |
| `layout.density`    | `comfortable`, `compact`                                                                               |
| `layout.posters`    | `small`, `medium`, `large`                                                                             |
| `layout.corners`    | `soft`, `square`                                                                                       |
| `layout.backdrops`  | Boolean                                                                                                |
| `layout.motion`     | `system`, `reduced`                                                                                    |

Colors use six-digit hex values. Imports are limited to 16 KB and require foreground contrast of at least 4.5:1 against the three surfaces. `accentText` selects the foreground for filled accent controls. Unknown properties are discarded; themes cannot load scripts, CSS, fonts, or external resources.

`themeMetrics` translates layout choices into numeric corner radii, spacing, poster width, and control height. Responsive adapters retain usable touch targets and may adapt navigation to the available width. Add new design options here, then implement their platform adapters rather than maintaining independent theme formats.

## Design references

Emby is the main visual reference. The comparison uses the products' official screenshots and documentation:

| Reference                                                                                                                                                       | Observed pattern                                                                                      | Foxytail application                                                                                                  |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| [Emby media details](https://emby.media/about.html) and [home-screen configuration](https://emby.media/support/articles/apps/common/User-Prefs-HomeScreen.html) | Prominent posters and backdrops, grouped media facts and playback actions, configurable presentation. | Artwork-led detail headers, clear play/resume actions, configurable navigation, density, poster sizes, and backdrops. |
| [Jellyfin](https://jellyfin.org/)                                                                                                                               | Library filtering and sorting, predictable navigation from movies and shows to their details.         | Search/filter toolbars, responsive poster grids, movie, series, and album detail views.                               |
| [Seerr](https://seerr.dev/), the continuation of Jellyseerr and Overseerr                                                                                       | Visual discovery, organized media information, advanced request options revealed when needed.         | Clear request actions and progressive disclosure of management controls.                                              |
| [Sonarr](https://sonarr.tv/)                                                                                                                                    | Multiple series views and focused management screens such as manual release search.                   | Compact operational controls and review workflows separate from poster browsing.                                      |

Foxytail uses its own palette and components: quiet surfaces, warm accent, consistent controls, artwork-led movie/series/album details, and dialogs with contained scrolling and keyboard focus restoration. These references inform presentation, not a promise of feature parity.
