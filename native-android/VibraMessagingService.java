package com.dipam03.vibra;

import android.app.PendingIntent;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.RemoteInput;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class VibraMessagingService extends MessagingService {
    static final String CHANNEL = "vibra_messages";
    static final String REPLY_KEY = "vibra_reply_text";
    static final String ACTION_REPLY = "com.dipam03.vibra.DIRECT_REPLY";

    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String,String> data = message.getData();
        if (!"message".equals(data.get("kind")) || !data.containsKey("reply_ticket")) {
            super.onMessageReceived(message);
            return;
        }
        String id = data.get("notification_id");
        if (!validId(id)) return;
        Intent reply = new Intent(this, VibraReplyReceiver.class).setAction(ACTION_REPLY)
            .setData(Uri.parse("vibra://reply/" + id))
            .putExtra("notification_id", id)
            .putExtra("target_id", data.get("target_id"))
            .putExtra("actor_id", data.get("actor_id"))
            .putExtra("title", data.get("title"))
            .putExtra("body", data.get("body"))
            .putExtra("reply_ticket", data.get("reply_ticket"));
        showMessage(this, reply, null, true, false);
        acknowledgeDelivery(data.get("reply_ticket"));
    }

    // A delivery receipt comes from the device actually receiving the FCM data;
    // Firebase accepting a send request is not enough to mark it delivered.
    private void acknowledgeDelivery(String ticket) {
        if (ticket == null || ticket.length() > 800) return;
        java.net.HttpURLConnection c = null;
        try {
            c = (java.net.HttpURLConnection) new java.net.URL("https://azkkitaakozolkwwjyqn.supabase.co/functions/v1/vibra-push-dispatch").openConnection();
            c.setRequestMethod("POST"); c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(2000); c.setReadTimeout(2500); c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json; charset=UTF-8");
            c.setRequestProperty("x-vibra-action","delivery-receipt");
            byte[] body = new org.json.JSONObject().put("ticket",ticket).toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
            c.setFixedLengthStreamingMode(body.length);
            try (java.io.OutputStream out=c.getOutputStream()) {out.write(body);}
            c.getResponseCode();
        } catch (Exception ignored) {
            // App synchronization can acknowledge delivery later if the network is offline.
        } finally { if(c!=null)c.disconnect(); }
    }

    static boolean validId(String id) {
        return id != null && id.matches("[0-9a-fA-F-]{36}");
    }

    static void showMessage(Context context, Intent source, String status, boolean canReply, boolean silent) {
        String id = source.getStringExtra("notification_id");
        if (!validId(id)) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null || !manager.areNotificationsEnabled()) return;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel channel = new NotificationChannel(CHANNEL, "Vibra messages", NotificationManager.IMPORTANCE_HIGH);
            channel.setDescription("Direct messages and chat requests");
            channel.setLockscreenVisibility(android.app.Notification.VISIBILITY_PRIVATE);
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        Intent open = context.getPackageManager().getLaunchIntentForPackage(context.getPackageName());
        if (open == null) return;
        open.setAction(Intent.ACTION_VIEW);
        open.setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        open.setData(Uri.parse("vibra://notification/" + id));
        open.putExtra("google.message_id", id);
        open.putExtra("notification_id", id);
        open.putExtra("kind", "message");
        open.putExtra("target_id", source.getStringExtra("target_id"));
        open.putExtra("actor_id", source.getStringExtra("actor_id"));
        PendingIntent tap = PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String title = source.getStringExtra("title");
        String body = source.getStringExtra("body");
        String content = status != null ? status : (body == null ? "New message" : body);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL)
            .setSmallIcon(com.dipam03.vibra.R.drawable.vibra_notification_icon)
            .setContentTitle(title == null ? "Vibra" : title)
            .setContentText(content)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(content))
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(silent);
        if (canReply) {
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= PendingIntent.FLAG_MUTABLE;
            PendingIntent action = PendingIntent.getBroadcast(context, 0, source, flags);
            RemoteInput input = new RemoteInput.Builder(REPLY_KEY).setLabel("Reply to message").build();
            NotificationCompat.Action.Builder reply = new NotificationCompat.Action.Builder(
                android.R.drawable.ic_menu_send, "Reply", action)
                .addRemoteInput(input).setAllowGeneratedReplies(true).setShowsUserInterface(false)
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY);
            if (Build.VERSION.SDK_INT >= 31) reply.setAuthenticationRequired(true);
            builder.addAction(reply.build());
        }
        manager.notify(id, 1, builder.build());
    }
}
