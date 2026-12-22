import { mount } from "../shared/boot";

mount("a", () => import("./scene"));
