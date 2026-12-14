import { createRequire } from "node:module";
import cfg from "@tierklinik-dobersberg/tailwind/config.js";

cfg.content = [
  "./src/**/*.{html,ts,css,scss}",
  "./node_modules/@tierklinik-dobersberg/angular/**/*.{mjs,js,html,css}"
]

cfg.theme.extend.fontWeight = {
  light: '200',
  normal: '300',
  medium: '400',
  semibold: '500',
  bold: '600'
}

// The typography plugin added by @tierklinik-dobersberg/tailwind 0.2.0 is an
// empty object when tailwind loads this configuration (once the shared config
// has been loaded, the config loader returns an incomplete module for
// @tailwindcss/typography, even for a plain require). Tailwind silently
// ignores invalid plugins, so classes like `prose` were missing and the build
// failed. Drop invalid entries and load the plugin with node's own require,
// bypassing the config loader.
const nodeRequire = createRequire(__filename);
cfg.plugins = cfg.plugins.filter(p => typeof p === 'function' || typeof p?.handler === 'function');
cfg.plugins.push(nodeRequire('@tailwindcss/typography'));

cfg.plugins.push(require('@tailwindcss/container-queries'));

export default cfg;
