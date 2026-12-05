-- Separate database for the automated integration tests, so running tests never touches dev data.
CREATE DATABASE fena_orders_test OWNER fena;
