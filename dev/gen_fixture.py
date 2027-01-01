"""生成示意数据：复刻 ZTEPlus v2.4.4 host_api /v1/network 与 /v1/devices 的返回结构。

21 台设备（在线 19 / 离线 2 / 有线 4 / 无线 17）的名称、MAC、IP 与速率均为合成示意数据，
字段结构按 v2.4.4 真实 host_api 返回填充，仅用于离线联调与截图。
"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
NOW_ONLINE = "2027-01-01T10:05:02+08:00"
NOW_OFFLINE_1 = "2027-01-01T04:52:10+08:00"
NOW_OFFLINE_2 = "2026-12-31T21:30:44+08:00"

def dev(mac, name, ip, **kw):
    d = {
        "mac": mac, "ip": ip, "alias": name, "role": "adblock_only", "adblock_bypass": False,
        "known": True, "online": True, "last_seen": NOW_ONLINE, "uu_coexist": False, "smart_home": False,
        "internet_paused": False, "conn_count": 1, "rx_bps": 0, "tx_bps": 0,
        "rx_bps_est": 0, "tx_bps_est": 0, "rx_bytes_est": 0, "tx_bytes_est": 0,
    }
    d.update(kw)
    return d

devices = [
    # ---------- 有线 4 台（副路由 + 3 台直连） ----------
    dev("3c:cd:5d:aa:00:01", "晴天AX3000（副路由）", "192.168.5.19",
        hostname="ZXSLC-SR6105", stock_alias="晴天AX3000", vendor="ZTE", icon="router",
        interface="eth1", connection_type="wired", port_label="LAN1", link_mbps=1000,
        is_mesh_node=True, mesh_name="晴天AX3000", conn_count=3, rx_bps=15000, tx_bps=21000,
        rate_source="laninfo", uptime_seconds=284200),
    dev("a8:9c:ed:10:02:11", "飞牛FnOS", "192.168.5.175",
        hostname="fnOS", vendor="FeiNiu", icon="nas", interface="eth2", connection_type="wired",
        port_label="LAN2", link_mbps=1000, conn_count=13, rx_bps=80490, tx_bps=89420, rate_source="port",
        uptime_seconds=262800),
    dev("04:d4:c4:20:03:22", "书房台式机", "192.168.5.88",
        hostname="DESKTOP-7K2N1", vendor="ASUSTeK", icon="laptop", interface="eth3", connection_type="wired",
        port_label="LAN3", link_mbps=1000, conn_count=5, rx_bps=430080, tx_bps=98300, rate_source="port"),
    dev("8c:79:f5:30:04:33", "客厅机顶盒", "192.168.5.63",
        hostname="MiBox", vendor="Xiaomi", icon="tv", interface="eth4", connection_type="wired",
        port_label="LAN4", link_mbps=1000, conn_count=2, rate_source="port"),
    # ---------- 晴天AX3000 子路由下的 3 台无线终端 ----------
    dev("64:64:4a:40:05:44", "主卧空调", "192.168.5.41",
        vendor="Midea", icon="smarthome", interface="wlan1", connection_type="wifi", wifi_band="5G",
        mesh_parent="晴天AX3000", mesh_parent_mac="3c:cd:5d:aa:00:01",
        signal_dbm=-56, link_mbps=866, wifi_mode="802.11ac", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("78:8a:20:50:06:55", "次卧小爱音箱", "192.168.5.52",
        vendor="Xiaomi", icon="speaker", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        mesh_parent="晴天AX3000", mesh_parent_mac="3c:cd:5d:aa:00:01",
        signal_dbm=-63, link_mbps=144, wifi_mode="802.11n", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("58:96:1d:60:07:66", "阳台摄像头", "192.168.5.67",
        vendor="TP-LINK", icon="camera", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        mesh_parent="晴天AX3000", mesh_parent_mac="3c:cd:5d:aa:00:01",
        signal_dbm=-71, link_mbps=72, wifi_mode="802.11n", conn_count=1,
        rx_bps=24000, tx_bps=6800, rate_source="wifi", uptime_seconds=172800),
    # ---------- 主路由 2.4 GHz：7 台（在线 6 + 离线 1） ----------
    dev("ac:4b:ad:70:08:77", "石头扫地机器人P20Max", "192.168.5.2",
        vendor="Roborock", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-67, link_mbps=86, wifi_mode="802.11n", smart_home=True, conn_count=7,
        rx_bps=32, tx_bps=261, rate_source="wifi"),
    dev("34:ea:e7:80:09:88", "米家空气净化器4Lite", "192.168.5.12",
        vendor="Xiaomi", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-61, link_mbps=72, wifi_mode="802.11n", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("8c:53:c3:90:0a:99", "主卧智能马桶插座", "192.168.5.18",
        vendor="Aqara", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-67, link_mbps=65, wifi_mode="802.11n", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("b4:0f:3b:a0:0b:aa", "史密斯A.O热水器", "192.168.5.27",
        vendor="A.O.Smith", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-58, link_mbps=72, wifi_mode="802.11n", smart_home=True, conn_count=1,
        rx_bps=35, tx_bps=57, rate_source="wifi"),
    dev("d0:3a:8c:b0:0c:bb", "WalleCubeUPS", "192.168.5.33",
        vendor="WalleCube", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-63, link_mbps=65, wifi_mode="802.11n", smart_home=True, conn_count=1,
        rx_bps=22, tx_bps=51, rate_source="wifi"),
    dev("e4:aa:ea:c0:0d:cc", "阳台温湿度计", "192.168.5.44",
        vendor="Xiaomi", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-72, link_mbps=54, wifi_mode="802.11n", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("f0:c8:8b:d0:0e:dd", "米家台灯2", "192.168.5.49",
        vendor="Xiaomi", icon="smarthome", interface="wlan0", connection_type="wifi", wifi_band="2.4G",
        signal_dbm=-80, link_mbps=48, wifi_mode="802.11n", smart_home=True, online=False,
        last_seen=NOW_OFFLINE_1, conn_count=0, rate_source="wifi"),
    # ---------- 主路由 5 GHz：7 台（在线 6 + 离线 1） ----------
    dev("cc:08:e0:e0:0f:ee", "iPhone 17 Pro", "192.168.5.31",
        hostname="iPhone", vendor="Apple", icon="phone", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-52, link_mbps=1200, wifi_mode="802.11ax", conn_count=24,
        rx_bps=20550000, tx_bps=1980000, rate_source="wifi", uptime_seconds=73800),
    dev("60:3e:5f:f0:10:0f", "MacBook Air", "192.168.5.42",
        hostname="MacBook-Air", vendor="Apple", icon="laptop", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-55, link_mbps=1200, wifi_mode="802.11ax", conn_count=18,
        rx_bps=1240000, tx_bps=310000, rate_source="wifi", uptime_seconds=21540),
    dev("7c:d1:c3:00:11:1a", "客厅电视", "192.168.5.23",
        hostname="LivingRoomTV", vendor="Sony", icon="tv", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-58, link_mbps=866, wifi_mode="802.11ac", conn_count=2, rate_source="wifi"),
    dev("a0:bc:37:10:12:2b", "iPad Air", "192.168.5.46",
        hostname="iPad", vendor="Apple", icon="tablet", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-64, link_mbps=1200, wifi_mode="802.11ax", conn_count=1, rate_source="wifi"),
    dev("70:8a:09:20:13:3c", "儿童手表", "192.168.5.57",
        vendor="XTC", icon="watch", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-74, link_mbps=286, wifi_mode="802.11ac", smart_home=True, conn_count=1, rate_source="wifi"),
    dev("24:cf:24:30:14:4d", "小米平板 7", "192.168.5.61",
        hostname="Pad7", vendor="Xiaomi", icon="tablet", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-66, link_mbps=866, wifi_mode="802.11ac", conn_count=1, rate_source="wifi"),
    dev("50:ec:50:40:15:5e", "智能门铃", "192.168.5.70",
        vendor="Aqara", icon="camera", interface="wlan1", connection_type="wifi",
        wifi_band="5G", signal_dbm=-76, link_mbps=286, wifi_mode="802.11ac", smart_home=True, online=False,
        last_seen=NOW_OFFLINE_2, conn_count=0, rate_source="wifi"),
]

network = {
    "ok": True,
    "network": {
        "model": "巡天 BE5100",
        "lan_ip": "192.168.5.1",
        "lan_bridge": "br-lan",
        "lan_cidr": "192.168.5.1/24",
        "wan_iface": "ppp0",
        "dns_port": 1054,
        "host_vendor": "zte",
        "hw_tier": "pro",
        "ports": [
            {"name": "eth0", "max_speed_mbps": 2500, "role": "wan", "link_up": True, "port_summary": "W-2.5-WAN"},
            {"name": "eth1", "max_speed_mbps": 1000, "role": "lan", "link_up": True, "port_summary": "E-1-LAN1"},
            {"name": "eth2", "max_speed_mbps": 1000, "role": "lan", "link_up": True, "port_summary": "E-2-LAN2"},
            {"name": "eth3", "max_speed_mbps": 1000, "role": "lan", "link_up": True, "port_summary": "E-3-LAN3"},
            {"name": "eth4", "max_speed_mbps": 1000, "role": "lan", "link_up": True, "port_summary": "E-4-LAN4"},
            {"name": "eth5", "max_speed_mbps": 1000, "role": "lan", "link_up": False, "port_summary": "E-5-LAN5"},
        ],
        "radios": [
            {"iface": "wlan0", "band": "2.4G", "channel": 6, "width_mhz": 40, "tx_power_dbm": 20, "client_count": 6},
            {"iface": "wlan1", "band": "5G", "channel": 149, "width_mhz": 80, "tx_power_dbm": 23, "client_count": 6},
        ],
        "usb_present": False,
        "usb_connected": 0,
        "usb_bound": False,
        "mesh": {
            "enabled": True, "role": "master", "online_count": 1, "total_count": 1, "main_clients": 16,
            "nodes": [{
                "id": "node-1", "name": "晴天AX3000", "stock_name": "ZXSLC SR6105", "model": "ZXSLC SR6105",
                "mac": "3c:cd:5d:aa:00:01", "ip": "192.168.5.19", "online": True, "backhaul": "wired",
                "interface": "eth1", "port_label": "LAN1", "link_mbps": 1000, "client_count": 3,
                "uptime_seconds": 284200, "parent_name": "巡天 BE5100", "parent_mac": "3c:cd:5d:aa:00:00", "hops": 1,
            }],
            "updated_at": "2027-01-01T10:05:00+08:00",
        },
    },
}

os.makedirs(HERE, exist_ok=True)
json.dump(network, open(os.path.join(HERE, "fixture_network.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
json.dump({"ok": True, "devices": devices}, open(os.path.join(HERE, "fixture_devices.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
online = sum(1 for d in devices if d["online"])
print("devices:", len(devices), "online:", online, "offline:", len(devices) - online)
