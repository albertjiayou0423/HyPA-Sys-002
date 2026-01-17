const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const multer = require('multer');
const fs = require('fs');
const cron = require('node-cron');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// Storage for devices, groups, schedules, and files
let devices = {}; // { socketId: { id, name, groups, status, currentContent } }
let groups = ['默认组', '1 楼组', '2 楼组'];
let schedules = [];
let files = [];
let activePTTController = null;

// Ensure uploads directory exists
if (!fs.existsSync('uploads')) {
    fs.mkdirSync('uploads');
}

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Multer setup for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const uniqueName = `${Date.now()}-${file.originalname}`;
    cb(null, uniqueName);
  }
});
const upload = multer({ storage });

// API Routes
app.get('/api/devices', (req, res) => res.json(Object.values(devices)));
app.get('/api/groups', (req, res) => res.json(groups));
app.post('/api/groups', (req, res) => {
    const { name } = req.body;
    if (name && !groups.includes(name)) {
        groups.push(name);
        io.emit('group_list_update', groups);
    }
    res.json(groups);
});
app.get('/api/files', (req, res) => {
    const filesInDir = fs.readdirSync('uploads/').filter(f => f !== '.gitkeep');
    res.json(filesInDir);
});
app.get('/api/schedules', (req, res) => res.json(schedules));

app.post('/api/upload', upload.single('audio'), (req, res) => {
    if (!req.file) return res.status(400).send('No file uploaded.');
    res.json({ filename: req.file.filename });
});

app.post('/api/schedules', (req, res) => {
    const schedule = { id: uuidv4(), ...req.body };
    schedules.push(schedule);
    setupSchedule(schedule);
    res.json(schedule);
});

app.delete('/api/schedules/:id', (req, res) => {
    const { id } = req.params;
    const index = schedules.findIndex(s => s.id === id);
    if (index !== -1) {
        if (schedules[index].task) schedules[index].task.stop();
        schedules.splice(index, 1);
        res.sendStatus(204);
    } else {
        res.status(404).send('Schedule not found');
    }
});

// Socket.io logic
io.on('connection', (socket) => {
    console.log('A user connected:', socket.id);

    socket.on('register', (data) => {
        const { type, name } = data;
        if (type === 'display') {
            devices[socket.id] = {
                id: socket.id,
                name: name || `播放端-${socket.id.substr(0, 4)}`,
                groups: ['默认组'],
                status: 'online',
                currentContent: '空闲'
            };
            io.emit('device_list_update', Object.values(devices));
            console.log(`Display device registered: ${devices[socket.id].name}`);
        } else if (type === 'controller') {
            socket.join('controllers');
            socket.emit('device_list_update', Object.values(devices));
            socket.emit('group_list_update', groups);
            socket.emit('schedule_list_update', schedules);
        }
    });

    socket.on('update_device', (data) => {
        const { id, name, groups: newGroups } = data;
        if (devices[id]) {
            devices[id].name = name || devices[id].name;
            devices[id].groups = newGroups || devices[id].groups;
            io.emit('device_list_update', Object.values(devices));
        }
    });

    // Broadcast commands
    socket.on('broadcast', (data) => {
        const { targets, type, content, options } = data;
        // targets can be 'all', a group name, or an array of socket IDs
        let targetSocketIds = [];
        if (targets === 'all') {
            targetSocketIds = Object.keys(devices);
        } else if (typeof targets === 'string') {
            // Assume it's a group name
            targetSocketIds = Object.keys(devices).filter(id => devices[id].groups.includes(targets));
        } else if (Array.isArray(targets)) {
            targetSocketIds = targets;
        }

        targetSocketIds.forEach(id => {
            io.to(id).emit('play_content', { type, content, options });
        });
    });

    // WebRTC Signaling
    socket.on('webrtc_start', (data) => {
        if (activePTTController && activePTTController !== socket.id) {
            socket.emit('error_msg', { message: '另一个控制端正在喊话中' });
            return;
        }
        activePTTController = socket.id;
        // Broadcast to targets that PTT is starting
        const { targets } = data;
        let targetSocketIds = getTargetSocketIds(targets);
        targetSocketIds.forEach(id => {
            io.to(id).emit('ptt_start', { from: socket.id });
        });
    });

    socket.on('webrtc_stop', () => {
        if (activePTTController === socket.id) {
            activePTTController = null;
            io.emit('ptt_stop');
        }
    });

    socket.on('webrtc_offer', (data) => {
        if (activePTTController !== socket.id) return;
        const { targetId, offer } = data;
        io.to(targetId).emit('webrtc_offer', { from: socket.id, offer });
    });

    socket.on('webrtc_answer', (data) => {
        const { targetId, answer } = data;
        io.to(targetId).emit('webrtc_answer', { from: socket.id, answer });
    });

    socket.on('webrtc_ice_candidate', (data) => {
        const { targetId, candidate } = data;
        io.to(targetId).emit('webrtc_ice_candidate', { from: socket.id, candidate });
    });

    socket.on('disconnect', () => {
        if (activePTTController === socket.id) {
            activePTTController = null;
            io.emit('ptt_stop');
        }
        if (devices[socket.id]) {
            delete devices[socket.id];
            io.emit('device_list_update', Object.values(devices));
            console.log('Display device disconnected:', socket.id);
        }
    });

    // Display end status feedback
    socket.on('status_feedback', (data) => {
        if (devices[socket.id]) {
            devices[socket.id].currentContent = data.currentContent;
            devices[socket.id].volume = data.volume;
            io.to('controllers').emit('device_list_update', Object.values(devices));
        }
    });
});

function getTargetSocketIds(targets) {
    let targetSocketIds = [];
    if (targets === 'all') {
        targetSocketIds = Object.keys(devices);
    } else if (typeof targets === 'string' && groups.includes(targets)) {
        targetSocketIds = Object.keys(devices).filter(id => devices[id].groups.includes(targets));
    } else if (Array.isArray(targets)) {
        targetSocketIds = targets;
    } else if (typeof targets === 'string') {
        // Individual socket ID
        targetSocketIds = [targets];
    }
    return targetSocketIds;
}

function setupSchedule(sch) {
    // sch.cron: cron expression, sch.type, sch.content, sch.targets, sch.options
    sch.task = cron.schedule(sch.cron, () => {
        console.log(`Executing scheduled task: ${sch.id}`);
        let targetSocketIds = getTargetSocketIds(sch.targets);

        targetSocketIds.forEach(id => {
            io.to(id).emit('play_content', { type: sch.type, content: sch.content, options: sch.options });
        });
    });
}

server.listen(PORT, () => {
    console.log(`Server is running on port ${PORT}`);
});
