import { Router } from "express";

const jarvisRouter = Router();

const WEATHER_CONDITION: Record<number, string> = {
  0: "Clear Sky", 1: "Mainly Clear", 2: "Partly Cloudy", 3: "Overcast",
  45: "Foggy", 48: "Icy Fog",
  51: "Light Drizzle", 53: "Drizzle", 55: "Heavy Drizzle",
  61: "Light Rain", 63: "Rain", 65: "Heavy Rain",
  71: "Light Snow", 73: "Snow", 75: "Heavy Snow", 77: "Snow Grains",
  80: "Rain Showers", 81: "Heavy Showers", 82: "Violent Showers",
  85: "Snow Showers", 86: "Heavy Snow Showers",
  95: "Thunderstorm", 96: "Thunderstorm w/ Hail", 99: "Severe Thunderstorm",
};

jarvisRouter.get("/jarvis/weather", async (req, res) => {
  try {
    const city = String(req.query.city ?? "London").trim();

    const geoRes = await fetch(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
    );
    const geoData = await geoRes.json() as any;

    if (!geoData.results?.length) {
      res.status(404).json({ error: "City not found" });
      return;
    }

    const { latitude, longitude, name, country } = geoData.results[0];

    const weatherRes = await fetch(
      `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      `&current=temperature_2m,weathercode,windspeed_10m,relativehumidity_2m` +
      `&temperature_unit=celsius&windspeed_unit=kmh`
    );
    const weatherData = await weatherRes.json() as any;
    const current = weatherData.current;

    res.json({
      city: `${name}, ${country}`,
      temperature: Math.round(current.temperature_2m),
      condition: WEATHER_CONDITION[current.weathercode as number] ?? "Unknown",
      windspeed: Math.round(current.windspeed_10m),
      humidity: current.relativehumidity_2m ?? null,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

export default jarvisRouter;
