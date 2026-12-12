package com.ticketbooking.time;

import java.time.Instant;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.Locale;

/**
 * EventBook stores and exchanges instants in UTC but shows people dates and times in Indian
 * Standard Time. The zone is fixed, so the output never depends on the server's default zone.
 */
public final class IndianTime {
    public static final ZoneId ZONE = ZoneId.of("Asia/Kolkata");

    private static final DateTimeFormatter FORMAT =
            DateTimeFormatter.ofPattern("d MMM yyyy, h:mm a 'IST'", Locale.US).withZone(ZONE);

    private IndianTime() {
    }

    /** Formats an instant as, for example, "25 Dec 2026, 6:00 PM IST". */
    public static String format(Instant instant) {
        return FORMAT.format(instant);
    }
}
