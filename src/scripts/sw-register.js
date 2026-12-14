// Service Worker の登録（オフライン対応）。
// CSP で Trusted Types を必須にしているため、登録する URL は専用のポリシー経由で渡す。
const SW_URL = './sw.js';

// Trusted Types 未対応のブラウザ向けの最小限の代替（Modern Web Guidance: trusted-types）。
if (!window.trustedTypes) {
    window.trustedTypes = { createPolicy: (name, rules) => rules };
}

let policy;

function getPolicy() {
    policy ??= window.trustedTypes.createPolicy('kozo-sw', {
        createScriptURL(url) {
            if (url !== SW_URL) {
                throw new TypeError(`Service Worker として登録できない URL です: ${url}`);
            }
            return url;
        },
    });
    return policy;
}

/**
 * Service Worker を登録する。使えない環境（file:// など）や登録に失敗したときは undefined を返す。
 * @returns {Promise<ServiceWorkerRegistration | undefined>}
 */
export async function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return undefined;
    try {
        return await navigator.serviceWorker.register(getPolicy().createScriptURL(SW_URL));
    } catch {
        return undefined;
    }
}

registerServiceWorker();
