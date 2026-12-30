import { convexAuthNextjsMiddleware, createRouteMatcher, nextjsMiddlewareRedirect } from "@convex-dev/auth/nextjs/server";

// La invitación y la autorización del asistente se abren con o sin sesión
const isPublicPage = createRouteMatcher(["/login", "/invitacion", "/conectar"]);

export default convexAuthNextjsMiddleware(async (request, { convexAuth }) => {
  const isAuth = await convexAuth.isAuthenticated();

  if (request.nextUrl.pathname === "/login" && isAuth) {
    return nextjsMiddlewareRedirect(request, "/inicio");
  }

  if (!isPublicPage(request) && !isAuth) {
    return nextjsMiddlewareRedirect(request, "/login");
  }
});

export const config = {
  matcher: ["/((?!.*\\..*|_next).*)", "/", "/(api|trpc)(.*)"],
};
