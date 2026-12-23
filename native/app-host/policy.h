#pragma once

#include <windows.h>
#include <WebView2.h>
#include <wrl.h>
#include <string_view>

// Install once on a fresh view before loading any content. Discard the view
// on failure, including when the runtime lacks an essential restriction.
inline HRESULT RestrictView(ICoreWebView2* view) {
    using Microsoft::WRL::Callback;
    using Microsoft::WRL::ComPtr;
    if (!view) return E_POINTER;

    ComPtr<ICoreWebView2_18> locked;
    HRESULT hr = view->QueryInterface(IID_PPV_ARGS(locked.GetAddressOf()));
    if (FAILED(hr)) return hr;
    ComPtr<ICoreWebView2Settings> base;
    hr = view->get_Settings(base.GetAddressOf());
    if (FAILED(hr)) return hr;
    if (!base) return E_UNEXPECTED;
    ComPtr<ICoreWebView2Settings4> settings;
    hr = base.As(&settings);
    if (FAILED(hr)) return hr;

    // Leave scripts enabled for the app. No native bridge, browser UI or
    // default alert/confirm/prompt dialogs are available to page scripts.
    if (FAILED(hr = settings->put_AreHostObjectsAllowed(FALSE)) ||
        FAILED(hr = settings->put_IsWebMessageEnabled(FALSE)) ||
        FAILED(hr = settings->put_AreDefaultScriptDialogsEnabled(FALSE)) ||
        FAILED(hr = settings->put_AreBrowserAcceleratorKeysEnabled(FALSE)) ||
        FAILED(hr = settings->put_AreDefaultContextMenusEnabled(FALSE)) ||
        FAILED(hr = settings->put_AreDevToolsEnabled(FALSE)) ||
        FAILED(hr = settings->put_IsBuiltInErrorPageEnabled(FALSE)) ||
        FAILED(hr = settings->put_IsGeneralAutofillEnabled(FALSE)) ||
        FAILED(hr = settings->put_IsPasswordAutosaveEnabled(FALSE))) return hr;

    // Each callback lives as long as this view and captures no COM objects.
    const auto on = [&](auto add, auto handler) -> HRESULT {
        if (!handler) return E_OUTOFMEMORY;
        EventRegistrationToken token{};
        return (locked.Get()->*add)(handler.Get(), &token);
    };

    hr = on(&ICoreWebView2::add_NavigationStarting,
        Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) -> HRESULT {
                constexpr std::wstring_view root = L"https://app.vela.invalid/";
                LPWSTR uri = nullptr;
                const HRESULT result = args->get_Uri(&uri);
                const std::wstring_view address = uri ? uri : L"";
                const bool allowed = SUCCEEDED(result) && address.substr(0, address.find(L'#')) == root;
                CoTaskMemFree(uri);
                return allowed ? S_OK : args->put_Cancel(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2::add_FrameNavigationStarting,
        Callback<ICoreWebView2NavigationStartingEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NavigationStartingEventArgs* args) {
                return args->put_Cancel(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2::add_NewWindowRequested,
        Callback<ICoreWebView2NewWindowRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2NewWindowRequestedEventArgs* args) {
                return args->put_Handled(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2::add_PermissionRequested,
        Callback<ICoreWebView2PermissionRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2PermissionRequestedEventArgs* args) {
                return args->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2_4::add_DownloadStarting,
        Callback<ICoreWebView2DownloadStartingEventHandler>(
            [](ICoreWebView2*, ICoreWebView2DownloadStartingEventArgs* args) {
                return args->put_Cancel(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2_5::add_ClientCertificateRequested,
        Callback<ICoreWebView2ClientCertificateRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2ClientCertificateRequestedEventArgs* args) {
                return args->put_Cancel(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2_10::add_BasicAuthenticationRequested,
        Callback<ICoreWebView2BasicAuthenticationRequestedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2BasicAuthenticationRequestedEventArgs* args) {
                return args->put_Cancel(TRUE);
            }));
    if (FAILED(hr)) return hr;

    hr = on(&ICoreWebView2_14::add_ServerCertificateErrorDetected,
        Callback<ICoreWebView2ServerCertificateErrorDetectedEventHandler>(
            [](ICoreWebView2*, ICoreWebView2ServerCertificateErrorDetectedEventArgs* args) {
                return args->put_Action(COREWEBVIEW2_SERVER_CERTIFICATE_ERROR_ACTION_CANCEL);
            }));
    if (FAILED(hr)) return hr;

    return on(&ICoreWebView2_18::add_LaunchingExternalUriScheme,
        Callback<ICoreWebView2LaunchingExternalUriSchemeEventHandler>(
            [](ICoreWebView2*, ICoreWebView2LaunchingExternalUriSchemeEventArgs* args) {
                return args->put_Cancel(TRUE);
            }));
}
