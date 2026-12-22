import { mount } from "../shared/boot";

mount("b", () => import("./scene"));
