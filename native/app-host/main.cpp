// A fixed Windows launcher for one offline document. Only this executable,
// the bundled document and notices are needed alongside the WebView2 runtime.
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <bcrypt.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <wrl.h>
#include <WebView2.h>
#include <algorithm>
#include <filesystem>
#include <iterator>
#include <string>
#include <string_view>
#include <vector>
#include "policy.h"

using Microsoft::WRL::Callback;
using Microsoft::WRL::ComPtr;
namespace fs = std::filesystem;
namespace {
constexpr wchar_t home[] = L"https://app.vela.invalid/";
constexpr wchar_t headers[] =
    L"Content-Type: text/html; charset=utf-8\r\n"
    L"Cache-Control: no-store\r\n"
    L"Referrer-Policy: no-referrer\r\n"
    L"X-Content-Type-Options: nosniff\r\n"
    L"X-DNS-Prefetch-Control: off\r\n"
    L"Permissions-Policy: geolocation=(), microphone=(), camera=(), display-capture=(), usb=(), serial=(), payment=()\r\n"
    L"Content-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
    L"img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; "
    L"form-action 'none'; base-uri 'none'; frame-src 'none'; frame-ancestors 'none'; "
    L"object-src 'none'; worker-src 'none'\r\n";
constexpr UINT failed = WM_APP + 7;
constexpr UINT_PTR deadline = 1, passed = 2;
HWND window = nullptr;
bool testing = false, closing = false;
std::vector<BYTE> document;
fs::path profile;
ComPtr<ICoreWebView2Environment> environment;
ComPtr<ICoreWebView2Controller> controller;
ComPtr<ICoreWebView2> browser;

struct File {
    HANDLE value;
    ~File(){ if (value != INVALID_HANDLE_VALUE) CloseHandle(value); }
};

bool loadDocument() {
    wchar_t exe[32768];
    const DWORD length = GetModuleFileNameW(nullptr, exe, ARRAYSIZE(exe));
    if (!length || length >= ARRAYSIZE(exe)) return false;
    const auto file = fs::path(exe).parent_path() / L"app.vela";
    File handle{CreateFileW(file.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr,
                            OPEN_EXISTING, FILE_FLAG_OPEN_REPARSE_POINT, nullptr)};
    BY_HANDLE_FILE_INFORMATION info{};
    if (handle.value == INVALID_HANDLE_VALUE || GetFileType(handle.value) != FILE_TYPE_DISK ||
        !GetFileInformationByHandle(handle.value, &info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) ||
        info.nFileSizeHigh || !info.nFileSizeLow || info.nFileSizeLow > 8 * 1024 * 1024) return false;
    DWORD count = 0;
    document.resize(info.nFileSizeLow);
    if (!ReadFile(handle.value, document.data(), info.nFileSizeLow, &count, nullptr) ||
        count != info.nFileSizeLow ||
        !MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, reinterpret_cast<const char*>(document.data()),
                            static_cast<int>(count), nullptr, 0)) return false;

    // Keep storage across in-place edits and same-volume renames. Include
    // creation time because Windows can reuse file identifiers after deletion.
    FILE_ID_INFO fileId{};
    const BOOL queried = GetFileInformationByHandleEx(handle.value, FileIdInfo, &fileId, sizeof(fileId));
    if (!queried) {
        const DWORD error = GetLastError();
        if (error != ERROR_NOT_SUPPORTED && error != ERROR_INVALID_FUNCTION &&
            error != ERROR_INVALID_PARAMETER && error != ERROR_CALL_NOT_IMPLEMENTED) return false;
    }
    const bool identified = queried &&
        std::any_of(std::begin(fileId.FileId.Identifier), std::end(fileId.FileId.Identifier),
                    [](BYTE b) { return b != 0; });
    std::vector<BYTE> identity;
    identity.push_back(identified ? 1 : 0);
    auto append = [&](const void* p, size_t size) {
        const auto* bytes = static_cast<const BYTE*>(p);
        identity.insert(identity.end(), bytes, bytes + size);
    };
    append(&info.ftCreationTime, sizeof(info.ftCreationTime));
    if (identified) {
        append(&fileId.VolumeSerialNumber, sizeof(fileId.VolumeSerialNumber));
        append(fileId.FileId.Identifier, sizeof(fileId.FileId.Identifier));
    } else {
        // Filesystems without a stable file ID cannot preserve a moved profile.
        wchar_t location[32768];
        const DWORD n = GetFinalPathNameByHandleW(handle.value, location, ARRAYSIZE(location), FILE_NAME_NORMALIZED);
        if (!n || n >= ARRAYSIZE(location)) return false;
        append(location, n * sizeof(wchar_t));
    }
    BYTE hash[32];
    if (BCryptHash(BCRYPT_SHA256_ALG_HANDLE, nullptr, 0, identity.data(),
                   static_cast<ULONG>(identity.size()), hash, sizeof(hash)) < 0) return false;
    constexpr wchar_t hex[] = L"0123456789abcdef";
    std::wstring id;
    for (BYTE b : hash) {
        id.push_back(hex[b >> 4]);
        id.push_back(hex[b & 15]);
    }
    PWSTR local = nullptr;
    if (FAILED(SHGetKnownFolderPath(FOLDERID_LocalAppData, KF_FLAG_CREATE, nullptr, &local))) return false;
    profile = fs::path(local) / L"Vela Apps" / id;
    CoTaskMemFree(local);
    if (testing) profile = fs::path(exe).parent_path() / L".test-profile" / id;
    std::error_code ec;
    fs::create_directories(profile, ec);
    return !ec;
}

HRESULT abortLoad(int reason) {
    if (!closing) PostMessageW(window, failed, reason, 0);
    return S_OK;
}

void resize() {
    RECT rect{};
    if (controller && GetClientRect(window, &rect)) controller->put_Bounds(rect);
}

HRESULT serve(ICoreWebView2*, ICoreWebView2WebResourceRequestedEventArgs* args) {
    ComPtr<ICoreWebView2WebResourceRequest> request;
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT kind{};
    LPWSTR uri = nullptr, method = nullptr;
    bool ok = args && SUCCEEDED(args->get_ResourceContext(&kind)) &&
              kind == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT &&
              SUCCEEDED(args->get_Request(&request)) && request &&
              SUCCEEDED(request->get_Uri(&uri)) && uri && wcscmp(uri, home) == 0 &&
              SUCCEEDED(request->get_Method(&method)) && method && wcscmp(method, L"GET") == 0;
    CoTaskMemFree(uri);
    CoTaskMemFree(method);
    ComPtr<IStream> stream;
    if (ok) {
        stream.Attach(SHCreateMemStream(document.data(), static_cast<UINT>(document.size())));
        if (!stream) ok = false;
    }
    ComPtr<ICoreWebView2WebResourceResponse> response;
    if (!args || !environment ||
        FAILED(environment->CreateWebResourceResponse(stream.Get(), ok ? 200 : 403,
                ok ? L"OK" : L"Forbidden", headers, &response)) || !response ||
        FAILED(args->put_Response(response.Get()))) {
        if (browser) browser->Stop();
        return abortLoad(4);
    }
    return S_OK;
}

HRESULT titleChanged(ICoreWebView2* view, IUnknown*) {
    LPWSTR title = nullptr;
    if (SUCCEEDED(view->get_DocumentTitle(&title)) && title && *title) {
        if (testing) {
            if (!wcscmp(title, L"VELA_TEST_PASS")) SetTimer(window, passed, 500, nullptr);
            if (!wcscmp(title, L"VELA_TEST_FAIL")) abortLoad(8);
        } else {
            std::wstring text(title, wcsnlen_s(title, 100));
            for (auto& ch : text) if (ch < 32 || (ch >= 0x202a && ch <= 0x202e)) ch = L' ';
            SetWindowTextW(window, text.c_str());
        }
    }
    CoTaskMemFree(title);
    return S_OK;
}

HRESULT install(ICoreWebView2* view) {
    HRESULT hr = RestrictView(view);
    if (FAILED(hr)) return hr;
    ComPtr<ICoreWebView2_22> modern;
    if (FAILED(hr = browser.As(&modern))) return hr;
    EventRegistrationToken token{};
    auto filter = Callback<ICoreWebView2WebResourceRequestedEventHandler>(serve);
    auto title = Callback<ICoreWebView2DocumentTitleChangedEventHandler>(titleChanged);
    auto crash = Callback<ICoreWebView2ProcessFailedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2ProcessFailedEventArgs* args) -> HRESULT {
            COREWEBVIEW2_PROCESS_FAILED_KIND kind{};
            if (args && SUCCEEDED(args->get_ProcessFailedKind(&kind)) &&
                (kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED ||
                 kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED)) return abortLoad(5);
            return S_OK;
        });
    auto complete = Callback<ICoreWebView2NavigationCompletedEventHandler>(
        [](ICoreWebView2*, ICoreWebView2NavigationCompletedEventArgs* args) -> HRESULT {
            BOOL success = FALSE;
            if (FAILED(args->get_IsSuccess(&success)) || !success) {
                COREWEBVIEW2_WEB_ERROR_STATUS error{};
                if (SUCCEEDED(args->get_WebErrorStatus(&error)) &&
                    error == COREWEBVIEW2_WEB_ERROR_STATUS_OPERATION_CANCELED) return S_OK;
                return abortLoad(4);
            }
            if (!testing) KillTimer(window, deadline);
            return S_OK;
        });
    if (!filter || !title || !crash || !complete) return E_OUTOFMEMORY;
    if (FAILED(hr = modern->AddWebResourceRequestedFilterWithRequestSourceKinds(
            L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL, COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL)) ||
        FAILED(hr = view->add_WebResourceRequested(filter.Get(), &token)) ||
        FAILED(hr = view->add_DocumentTitleChanged(title.Get(), &token)) ||
        FAILED(hr = view->add_ProcessFailed(crash.Get(), &token)) ||
        FAILED(hr = view->add_NavigationCompleted(complete.Get(), &token))) return hr;
    return view->Navigate(home);
}

HRESULT onController(HRESULT hr, ICoreWebView2Controller* created) {
    if (closing) return S_OK;
    if (FAILED(hr) || !created) return abortLoad(3);
    controller = created;
    if (FAILED(created->get_CoreWebView2(&browser)) || !browser) return abortLoad(3);
    resize();
    if (FAILED(install(browser.Get()))) return abortLoad(3);
    return S_OK;
}

HRESULT onEnvironment(HRESULT hr, ICoreWebView2Environment* created) {
    if (closing) return S_OK;
    if (FAILED(hr) || !created) return abortLoad(2);
    environment = created;
    ComPtr<ICoreWebView2Environment7> actual;
    LPWSTR path = nullptr;
    std::error_code ec;
    const bool own = SUCCEEDED(environment.As(&actual)) && SUCCEEDED(actual->get_UserDataFolder(&path))
                     && path && fs::equivalent(path, profile, ec);
    CoTaskMemFree(path);
    if (!own) return abortLoad(6);
    auto ready = Callback<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(onController);
    if (!ready || FAILED(created->CreateCoreWebView2Controller(window, ready.Get()))) return abortLoad(3);
    return S_OK;
}

const wchar_t* message(int code) {
    if (code == 1) return L"Keep app.vela in the same folder as App.exe. Save the app again in Vela if a file is missing.";
    if (code == 2 || code == 3) return L"This app needs an up-to-date Microsoft Edge WebView2 Runtime. Install or update it from Microsoft and reopen the app.";
    if (code == 6) return L"Windows could not create a separate data folder for this app. Check your WebView2 profile settings.";
    return L"This app could not finish opening. Close it and try again. Your saved data stays on this device.";
}

int result = 0;
LRESULT CALLBACK procedure(HWND h, UINT m, WPARAM w, LPARAM l) {
    switch (m) {
    case WM_SIZE: resize(); return 0;
    case WM_DPICHANGED: {
        const RECT* r = reinterpret_cast<const RECT*>(l);
        SetWindowPos(h, nullptr, r->left, r->top, r->right - r->left, r->bottom - r->top,
                     SWP_NOZORDER | SWP_NOACTIVATE);
        return 0;
    }
    case WM_SETFOCUS:
        if (controller) controller->MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        return 0;
    case WM_TIMER:
        if (w == deadline) return abortLoad(7);
        if (w == passed && testing && !closing) { result = 0; DestroyWindow(h); }
        return 0;
    case failed:
        if (closing) return 0;
        closing = true;
        result = static_cast<int>(w);
        if (!testing) MessageBoxW(h, message(result), L"Could not open the app", MB_ICONERROR | MB_OK);
        DestroyWindow(h);
        return 0;
    case WM_DESTROY:
        closing = true;
        if (controller) controller->Close();
        browser.Reset();
        controller.Reset();
        environment.Reset();
        PostQuitMessage(result);
        return 0;
    }
    return DefWindowProcW(h, m, w, l);
}

int run(HINSTANCE instance, int show) {
    if (!loadDocument()) {
        if (!testing) MessageBoxW(nullptr, message(1), L"App files unavailable", MB_ICONERROR | MB_OK);
        return 1;
    }
    WNDCLASSW cls{};
    cls.hInstance = instance;
    cls.lpszClassName = L"VelaLocalApp";
    cls.lpfnWndProc = procedure;
    cls.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    cls.hbrBackground = reinterpret_cast<HBRUSH>(COLOR_WINDOW+1);
    if (!RegisterClassW(&cls)) return 3;
    const int dpi = static_cast<int>(GetDpiForSystem());
    const int width = std::min(MulDiv(1120, dpi, 96), GetSystemMetrics(SM_CXSCREEN));
    const int height = std::min(MulDiv(780, dpi, 96), GetSystemMetrics(SM_CYSCREEN));
    window = CreateWindowExW(0, cls.lpszClassName, L"Local app", WS_OVERLAPPEDWINDOW,
                 CW_USEDEFAULT, CW_USEDEFAULT, width, height, nullptr, nullptr, instance, nullptr);
    if (!window) return 3;
    if (!testing) ShowWindow(window, show);
    SetTimer(window, deadline, testing ? 16000 : 45000, nullptr);
    auto ready = Callback<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(onEnvironment);
    if (!ready || FAILED(CreateCoreWebView2EnvironmentWithOptions(nullptr, profile.c_str(), nullptr, ready.Get())))
        abortLoad(2);
    MSG msg{};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    return static_cast<int>(msg.wParam);
}
} // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR args, int show) {
    testing = args && !wcscmp(args, L"--vela-self-check");
    if (testing) result = 9;
    SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32);
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    if (testing) SetEnvironmentVariableW(L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
                    L"--disable-gpu --disable-gpu-compositing --disable-background-networking "
                    L"--disable-background-timer-throttling --disable-renderer-backgrounding "
                    L"--disable-backgrounding-occluded-windows");
    if (FAILED(CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED))) return 3;
    int code = run(instance, show);
    CoUninitialize();
    return code;
}

