package com.dipam03.vibra;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.RemoteInput;
import org.json.JSONObject;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class VibraReplyReceiver extends BroadcastReceiver {
    private static final ExecutorService WORKER = Executors.newFixedThreadPool(2);
    private static final String ENDPOINT = "https://azkkitaakozolkwwjyqn.supabase.co/functions/v1/vibra-push-dispatch";

    @Override public void onReceive(Context context, Intent intent) {
        if (!VibraMessagingService.ACTION_REPLY.equals(intent.getAction())) return;
        if (!VibraMessagingService.validId(intent.getStringExtra("notification_id"))) return;
        Bundle input = RemoteInput.getResultsFromIntent(intent);
        CharSequence value = input == null ? null : input.getCharSequence(VibraMessagingService.REPLY_KEY);
        String ticket = intent.getStringExtra("reply_ticket");
        if (value == null || ticket == null || ticket.length() > 800) return;
        String text = value.toString().trim();
        if (text.isEmpty() || text.codePointCount(0,text.length()) > 4000) return;
        Context app = context.getApplicationContext();
        // Keep the receiver alive while sending; network timeouts are shorter than its lifetime.
        PendingResult pending = goAsync();
        WORKER.execute(() -> {
            HttpURLConnection connection = null;
            boolean ok = false;
            boolean retry = true;
            try {
                connection = (HttpURLConnection) new URL(ENDPOINT).openConnection();
                connection.setRequestMethod("POST");
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(3500);
                connection.setReadTimeout(4500);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                connection.setRequestProperty("x-vibra-action","direct-reply");
                byte[] payload = new JSONObject().put("ticket",ticket).put("body",text).toString().getBytes(StandardCharsets.UTF_8);
                connection.setFixedLengthStreamingMode(payload.length);
                try (java.io.OutputStream stream = connection.getOutputStream()) { stream.write(payload); }
                int status = connection.getResponseCode();
                ok = status == 200;
                retry = status >= 500 || status == 429;
            } catch (Exception ignored) {
                // No message text, ticket or credential is written to logs.
            } finally {
                if (connection != null) connection.disconnect();
                try {
                    VibraMessagingService.showMessage(app,intent,
                        ok ? "Reply sent" : retry ? "Could not send. Tap Reply to retry." : "Reply unavailable. Open chat to continue.",
                        !ok && retry,true);
                } finally { pending.finish(); }
            }
        });
    }
}
