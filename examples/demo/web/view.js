import { get } from "./api.js";
export const refresh = () => get();
export const show = value => console.log(value);
