// src/pages/Login.jsx
import {useNavigate} from "react-router-dom";
import {Box, Paper, TextField, Button, Typography, Stack} from "@mui/material";

const buttonSx = {
    flex: 1,
    bgcolor: "primary.light",
    color: "primary.main",
    fontWeight: 700,
    textTransform: "none",
    "&:hover": { bgcolor: "#b3d9f0" },
};

export default function Login() {
    const navigate = useNavigate();

    return (
        <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", bgcolor: "primary.light" }}>
            <Paper
                elevation={0}
                sx={{ p: 4, width: 360, bgcolor: "secondary.main", borderRadius: 4, display: "flex", flexDirection: "column", gap: 3 }}
            >
                <Typography variant="h3" sx={{ color: "primary.main", textAlign: "center", fontSize: 32 }}>
                    Note Stream
                </Typography>

                <TextField label="Username" type="username" fullWidth />
                <TextField label="Password" type="password" fullWidth />

                <Stack direction="row" spacing={2}>
                    <Button variant="contained" size="large" onClick={() => navigate("/home")}>Log in</Button>
                    <Button variant="contained" size="large" >
                        Create
                    </Button>
                </Stack>

            </Paper>
        </Box>
    );
}