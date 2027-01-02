package com.ompbuddy.remote.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Card
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExtendedFloatingActionButton
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import android.widget.Toast
import com.ompbuddy.remote.shared.data.ConnectionState
import com.ompbuddy.remote.shared.data.RepositoryState
import com.ompbuddy.remote.shared.protocol.RemoteSession
import com.ompbuddy.remote.shared.protocol.titleOf

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SessionListScreen(
    state: RepositoryState,
    onRefresh: () -> Unit,
    onOpenSession: (RemoteSession) -> Unit,
    onNewSession: (String) -> Unit,
    onUnpair: () -> Unit
) {
    val context = LocalContext.current
    var selectedWorkspace by remember { mutableStateOf<String?>(null) }
    var menuOpen by remember { mutableStateOf(false) }
    var workspacePicker by remember { mutableStateOf(false) }
    val sessions = state.sessions.filter { selectedWorkspace == null || it.workspaceId == selectedWorkspace }

    val startNewSession = {
        val selected = selectedWorkspace
        when {
            selected != null -> onNewSession(selected)
            state.workspaces.size == 1 -> onNewSession(state.workspaces.first().id)
            state.workspaces.size > 1 -> workspacePicker = true
            else -> Toast.makeText(context, "暂无工作区", Toast.LENGTH_SHORT).show()
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(
                            state.desktopName.ifBlank { "OmpBuddy Remote" },
                            style = MaterialTheme.typography.titleMedium,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            connectionText(state.connectionState),
                            style = MaterialTheme.typography.bodySmall
                        )
                    }
                },
                actions = {
                    IconButton(
                        onClick = onRefresh,
                        enabled = state.connectionState == ConnectionState.Connected
                    ) {
                        Icon(Icons.Default.Refresh, contentDescription = "刷新")
                    }
                    Box {
                        IconButton(onClick = { menuOpen = true }) {
                            Icon(Icons.Default.MoreVert, contentDescription = "更多")
                        }
                        DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                            DropdownMenuItem(
                                text = { Text("解除配对") },
                                onClick = {
                                    menuOpen = false
                                    onUnpair()
                                }
                            )
                        }
                    }
                }
            )
        },
        floatingActionButton = {
            ExtendedFloatingActionButton(
                onClick = startNewSession,
                modifier = Modifier.semantics { contentDescription = "新会话" },
                icon = { Icon(Icons.Default.Add, contentDescription = null) },
                text = { Text("新会话") }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .padding(padding)
                .fillMaxSize()
        ) {
            if (state.workspaces.isNotEmpty()) {
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    item(key = "all") {
                        FilterChip(
                            selected = selectedWorkspace == null,
                            onClick = { selectedWorkspace = null },
                            label = { Text("全部") }
                        )
                    }
                    items(state.workspaces, key = { it.id }) { workspace ->
                        FilterChip(
                            selected = selectedWorkspace == workspace.id,
                            onClick = { selectedWorkspace = workspace.id },
                            label = { Text(workspace.name) }
                        )
                    }
                }
            }
            if (sessions.isEmpty()) {
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center
                ) {
                    Text(
                        if (state.sessions.isEmpty()) "暂无会话，点击新会话开始" else "该工作区暂无会话",
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 88.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(sessions, key = { it.id }) { session ->
                        SessionRow(session = session, onClick = { onOpenSession(session) })
                    }
                }
            }
        }
    }

    if (workspacePicker) {
        AlertDialog(
            onDismissRequest = { workspacePicker = false },
            title = { Text("选择工作区") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    state.workspaces.forEach { workspace ->
                        TextButton(
                            onClick = {
                                workspacePicker = false
                                onNewSession(workspace.id)
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(workspace.name, modifier = Modifier.fillMaxWidth())
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { workspacePicker = false }) { Text("取消") }
            }
        )
    }
}

@Composable
private fun SessionRow(session: RemoteSession, onClick: () -> Unit) {
    val isCli = session.mode == "cli"
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .then(if (isCli) Modifier else Modifier.clickable { onClick() })
    ) {
        Column(Modifier.padding(12.dp)) {
            Text(
                titleOf(session),
                style = MaterialTheme.typography.titleMedium,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
            )
            Spacer(Modifier.height(4.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    statusLabel(session.status),
                    style = MaterialTheme.typography.labelMedium,
                    color = if (session.status == "failed") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
                )
                val time = formatTime(session.updatedAt)
                if (time.isNotBlank()) {
                    Spacer(Modifier.width(12.dp))
                    Text(time, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (isCli) {
                    Spacer(Modifier.width(12.dp))
                    Text(
                        "CLI（不支持远程）",
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.error
                    )
                }
            }
        }
    }
}
