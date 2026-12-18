import java.net.HttpURLConnection;
import java.net.URI;

public final class HealthProbe {
    public static void main(String[] args) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) URI.create(args[0]).toURL().openConnection();
        connection.setConnectTimeout(1500);
        connection.setReadTimeout(4500);
        try { if (connection.getResponseCode() != 200) System.exit(1); }
        finally { connection.disconnect(); }
    }
}
