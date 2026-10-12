import { isRouteErrorResponse, Link, useRouteError } from "react-router";

export function RouteError() {
  const err = useRouteError();
  const message = isRouteErrorResponse(err) ? `${err.status} ${err.statusText}` : err instanceof Error ? err.message : "Unknown error";
  return (
    <div style={{ padding: 32 }}>
      <h1>Something went wrong</h1>
      <p>{message}</p>
      <p>Your saved data has not been changed. <Link to="/">Return to the dashboard</Link>.</p>
    </div>
  );
}
