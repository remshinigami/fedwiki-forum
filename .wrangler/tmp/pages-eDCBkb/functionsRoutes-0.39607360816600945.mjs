import { onRequest as __api___path___js_onRequest } from "C:\\Users\\rem.DESKTOP-Q58BUHJ\\Documents\\fedwiki\\functions\\api\\[[path]].js"

export const routes = [
    {
      routePath: "/api/:path*",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api___path___js_onRequest],
    },
  ]