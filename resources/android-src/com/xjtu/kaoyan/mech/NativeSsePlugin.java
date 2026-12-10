package com.xjtu.kaoyan.mech;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "NativeSse")
public class NativeSsePlugin extends Plugin {

    private static class StreamTask {
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        volatile HttpURLConnection connection;
        volatile Future<?> future;
    }

    private final ExecutorService executor = Executors.newCachedThreadPool();
    private final ConcurrentHashMap<String, StreamTask> activeStreams = new ConcurrentHashMap<>();

    @PluginMethod
    public void startStream(PluginCall call) {
        String streamId = call.getString("streamId");
        String urlStr = call.getString("url");
        JSObject headersObj = call.getObject("headers");
        String body = call.getString("body", "");

        if (streamId == null || streamId.isEmpty() || urlStr == null || urlStr.isEmpty()) {
            call.reject("Missing streamId or url");
            return;
        }

        StreamTask task = new StreamTask();
        StreamTask previous = activeStreams.put(streamId, task);
        if (previous != null) {
            cancelTask(previous);
        }

        call.resolve();

        task.future = executor.submit(() -> runStream(streamId, urlStr, headersObj, body, task));
    }

    @PluginMethod
    public void abortStream(PluginCall call) {
        String streamId = call.getString("streamId");
        if (streamId != null) {
            StreamTask task = activeStreams.remove(streamId);
            if (task != null) {
                cancelTask(task);
            }
        }
        call.resolve();
    }

    private void cancelTask(StreamTask task) {
        task.cancelled.set(true);
        HttpURLConnection conn = task.connection;
        if (conn != null) {
            try {
                conn.disconnect();
            } catch (Exception ignored) {
            }
        }
        Future<?> future = task.future;
        if (future != null) {
            future.cancel(true);
        }
    }

    private void runStream(
        String streamId,
        String urlStr,
        JSObject headersObj,
        String body,
        StreamTask task
    ) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            task.connection = conn;

            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setDoInput(true);
            conn.setUseCaches(false);
            conn.setConnectTimeout(30_000);
            conn.setReadTimeout(180_000);
            conn.setRequestProperty("Accept", "text/event-stream");
            conn.setRequestProperty("Content-Type", "application/json");

            if (headersObj != null) {
                Iterator<String> keys = headersObj.keys();
                while (keys.hasNext()) {
                    String key = keys.next();
                    String val = headersObj.getString(key);
                    if (val != null) {
                        conn.setRequestProperty(key, val);
                    }
                }
            }

            if (body != null && !body.isEmpty()) {
                byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                    os.flush();
                }
            }

            if (task.cancelled.get()) {
                return;
            }

            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) {
                String errBody = readStreamSnippet(conn.getErrorStream(), 500);
                if (!task.cancelled.get()) {
                    emitError(streamId, status, errBody.isEmpty() ? ("HTTP " + status) : errBody);
                }
                return;
            }

            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while (!task.cancelled.get() && (line = reader.readLine()) != null) {
                    JSObject payload = new JSObject();
                    payload.put("streamId", streamId);
                    payload.put("chunk", line + "\n");
                    notifyListeners("sseChunk", payload);
                }
            }

            if (!task.cancelled.get()) {
                JSObject donePayload = new JSObject();
                donePayload.put("streamId", streamId);
                notifyListeners("sseDone", donePayload);
            }
        } catch (Exception e) {
            if (!task.cancelled.get()) {
                String msg = e.getMessage();
                emitError(streamId, 0, msg != null && !msg.isEmpty() ? msg : e.getClass().getSimpleName());
            }
        } finally {
            activeStreams.remove(streamId, task);
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
    }

    private void emitError(String streamId, int status, String message) {
        JSObject payload = new JSObject();
        payload.put("streamId", streamId);
        payload.put("status", status);
        payload.put("message", message);
        notifyListeners("sseError", payload);
    }

    private String readStreamSnippet(InputStream stream, int maxChars) {
        if (stream == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(
            new InputStreamReader(stream, StandardCharsets.UTF_8)
        )) {
            char[] buf = new char[256];
            int n;
            while ((n = reader.read(buf)) != -1 && sb.length() < maxChars) {
                int toAppend = Math.min(n, maxChars - sb.length());
                sb.append(buf, 0, toAppend);
            }
        } catch (Exception ignored) {
        }
        return sb.toString().trim();
    }

    @Override
    protected void handleOnDestroy() {
        for (StreamTask task : activeStreams.values()) {
            cancelTask(task);
        }
        activeStreams.clear();
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
