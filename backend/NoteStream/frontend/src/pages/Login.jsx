// src/pages/Login.jsx
import {useState} from "react";
import {Alert, Box, Paper, TextField, Button, Typography, Stack} from "@mui/material";

export default function Login({ onSubmit, busy, error, message, configured }) {
    const [signup, setSignup] = useState(false);

    return (
        <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "primary.light" }}>
            <Paper
                component="form"
                onSubmit={(event) => onSubmit(event, signup)}
                elevation={0}
                sx={{ p: 4, width: 360, bgcolor: "secondary.main", borderRadius: 4, display: "flex", flexDirection: "column", gap: 3 }}
            >
                <Typography variant="h3" sx={{ color: "primary.main", textAlign: "center", fontSize: 32 }}>
                    Note Stream
                </Typography>

                {!configured && <Alert severity="warning">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local, then restart Vite.</Alert>}
                {error && <Alert severity="error">{error}</Alert>}
                {message && <Alert severity="info" role="status">{message}</Alert>}
                <TextField label="Email" name="email" type="email" autoComplete="email" required fullWidth />
                <TextField label="Password" name="password" type="password" autoComplete={signup ? "new-password" : "current-password"} required fullWidth />

                <Stack direction="row" spacing={2}>
                    <Button type="submit" variant="contained" disabled={busy || !configured}>
                        {signup ? "Create account" : "Log in"}
                    </Button>
                    <Button type="button" disabled={busy} onClick={() => setSignup(value => !value)}>
                        {signup ? "Back to log in" : "Create an account"}
                    </Button>
                </Stack>

            </Paper>
        </Box>
    );
}
