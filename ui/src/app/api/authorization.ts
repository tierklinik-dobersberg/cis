import { HttpErrorResponse, HttpEvent, HttpHandler, HttpInterceptor, HttpRequest } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { injectAccessTokenRefresher } from '@tierklinik-dobersberg/angular/connect';
import { Observable, from, throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

/**
 * Refreshes the access token if a request to the cis API (/api) is rejected
 * because the access token is missing or expired, and retries the request.
 *
 * It uses the same AccessTokenRefresher as the connect clients so all
 * requests share a single refresh, and the token is also refreshed
 * proactively before it expires.
 */
@Injectable({
  providedIn: 'root'
})
export class AuthorizationInterceptor implements HttpInterceptor {
  private readonly refresher = injectAccessTokenRefresher();

  intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
    if (!req.url.startsWith('/api')) {
      return next.handle(req);
    }

    // don't send requests with a token that is about to be replaced.
    return from(this.refresher.waitForPendingRefresh())
      .pipe(
        switchMap(() => {
          const generation = this.refresher.generation;

          return next.handle(req)
            .pipe(
              catchError(err => {
                // 401: the access token is missing or expired. 403 is still
                // handled for cisidm versions that reported expired tokens as
                // forbidden in the forward-auth endpoint.
                if (!(err instanceof HttpErrorResponse) || (err.status !== 401 && err.status !== 403)) {
                  return throwError(() => err);
                }

                return from(this.refresher.refreshForRequest(generation))
                  .pipe(
                    // the unauthenticated handlers have been notified already
                    catchError(() => throwError(() => err)),
                    switchMap(() => next.handle(req)),
                  );
              }),
            );
        }),
      );
  }
}
