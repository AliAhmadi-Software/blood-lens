import { get } from "./api.js";
export { show } from "./view.js";
const load = () => import("./view.js");
const lazy = name => import(name);
// require("./fake")
get();
