package com.ticketbooking.notification;

import com.ticketbooking.time.IndianTime;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;

@Component
class NotificationEmailSender {
    private final JavaMailSender mail;
    private final ObjectMapper json;
    private final String from;

    NotificationEmailSender(JavaMailSender mail, ObjectMapper json,
                            @Value("${notification.mail.from:no-reply@ticketbooking.local}") String from) {
        this.mail = mail;
        this.json = json;
        this.from = from;
    }

    void send(NotificationOutboxStore.Claim claim) {
        JsonNode payload = json.readTree(claim.payload());
        boolean confirmed = switch (claim.type()) {
            case "BOOKING_CONFIRMED" -> true;
            case "BOOKING_CANCELLED" -> false;
            default -> throw new IllegalArgumentException("Unsupported notification type");
        };
        String recipient = value(payload, "recipientEmail", claim.fallbackEmail());
        String name = value(payload, "recipientName", claim.fallbackName());
        String booking = value(payload, "bookingId", "");
        String eventName = value(payload, "eventName", claim.fallbackEventName());
        String eventCode = value(payload, "eventCode", claim.fallbackEventCode());
        String venue = value(payload, "eventVenue", claim.fallbackVenue());
        String startsAt = value(payload, "eventStartsAt", claim.fallbackStartsAt().toString());
        String status = confirmed ? "CONFIRMED" : "CANCELLED";
        SimpleMailMessage message = new SimpleMailMessage();
        message.setFrom(from);
        message.setTo(recipient);
        message.setSubject(confirmed ? "Booking confirmed | #" + booking : "Booking cancelled | #" + booking);
        message.setText("Hello " + name + ",\n\n"
                + (confirmed ? "Your booking is confirmed." : "Your booking has been cancelled.")
                + "\n\nBooking reference: #" + booking
                + "\nEvent: " + eventName + " (" + eventCode + ")"
                + "\nVenue: " + venue
                + "\nStarts at: " + IndianTime.format(Instant.parse(startsAt))
                + "\nTickets: " + value(payload, "tickets", "")
                + "\nUnit price: " + value(payload, "currency", "INR") + " "
                + price(payload, "unitPrice")
                + "\nTotal price: " + value(payload, "currency", "INR") + " "
                + price(payload, "totalPrice")
                + "\nStatus: " + status
                + "\n\nThank you,\nEvent Ticket Booking System\n");
        mail.send(message);
    }

    private static String value(JsonNode payload, String key, String fallback) {
        JsonNode node = payload.path(key);
        return node.isMissingNode() || node.isNull() ? fallback : node.asText();
    }

    private static String price(JsonNode payload, String key) {
        return new BigDecimal(value(payload, key, "0"))
                .setScale(2, RoundingMode.UNNECESSARY).toPlainString();
    }
}
