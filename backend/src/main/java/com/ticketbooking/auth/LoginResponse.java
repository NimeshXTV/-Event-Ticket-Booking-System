package com.ticketbooking.auth;

record LoginResponse(String accessToken, String tokenType, long expiresIn) {
}
